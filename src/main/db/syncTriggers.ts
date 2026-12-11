/**
 * Gatilhos do SQLite que registram em `sync_log` toda mudança dos dados sincronizáveis (docs/SYNC.md §6).
 * Ficam no banco para nenhum ponto de escrita do app esquecer de registrar. Funções do app usadas aqui
 * (registradas em `sync/state.ts`): `sync_hlc()` carimba a mudança e `sync_applying()` vale 1 enquanto o motor aplica
 * mudanças vindas de fora (para não ecoar de volta).
 *
 * `sync_log` guarda só a última operação de cada linha (`UNIQUE (e, k)` + upsert): a posição do vídeo
 * muda a cada poucos segundos e não pode virar milhares de linhas.
 */

const NEW_ID = 'lower(hex(randomblob(16)))'
const DRIVE = "c.root_path LIKE 'gdrive:%'"

/** JSON `{c: curso (pasta do Drive), r: caminho da aula}` da aula `lessonId`; NULL se não houver. */
const lessonRef = (lessonId: string) =>
  `(SELECT json_object('c', c.root_path, 'r', l.rel_path) FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ${lessonId} AND ${DRIVE})`

/** A aula está num curso do Drive (só esses sincronizam: o celular não tem os arquivos locais). */
const inDriveCourse = (lessonId: string) =>
  `EXISTS (SELECT 1 FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ${lessonId} AND ${DRIVE})`


/** O que cada entidade leva no log (as mesmas expressões servem aos gatilhos e à carga inicial). */
const NOTE_DATA = `json_object('lesson', json(${lessonRef('n.lesson_id')}), 'ts', n.timestamp_sec, 'body', n.body_md, 'page', n.page, 'asset', n.asset_path, 'created', n.created_at, 'updated', n.updated_at)`
const PROGRESS_KEY = "c.root_path || '|' || l.rel_path"
const PROGRESS_DATA = "json_object('c', c.root_path, 'r', l.rel_path, 'pos', p.position_sec, 'dur', p.duration_sec, 'done', p.completed_at, 'fav', p.favorite, 'last', p.last_watched_at)"
const PROGRESS_FROM = 'lesson_progress p JOIN lessons l ON l.id = p.lesson_id JOIN courses c ON c.id = l.course_id'
const DECK_DATA = "json_object('title', d.title, 'description', d.description, 'course', (SELECT c.root_path FROM courses c WHERE c.id = d.course_id AND c.root_path LIKE 'gdrive:%'), 'options', d.options_json, 'created', d.created_at, 'updated', d.updated_at)"
const CARD_DATA_V1 = `json_object('deck', dk.sync_id, 'front', cd.front, 'back', cd.back, 'lesson', json(${lessonRef('cd.lesson_id')}), 'ts', cd.timestamp_sec, 'created', cd.created_at, 'updated', cd.updated_at)`
/** A partir da migração 20 a carta leva também o ponto de partida do agendamento (`base`, docs/SYNC.md §5). */
const CARD_DATA = `json_object('deck', dk.sync_id, 'front', cd.front, 'back', cd.back, 'lesson', json(${lessonRef('cd.lesson_id')}), 'ts', cd.timestamp_sec, 'created', cd.created_at, 'updated', cd.updated_at, 'base', json(cd.sched_base_json))`
const CARD_FROM = 'cards cd JOIN decks dk ON dk.id = cd.deck_id'
export const REVIEW_DATA = "json_object('card', cd.sync_id, 'at', r.reviewed_at, 'rating', r.rating, 'stateBefore', r.state_before, 'intervalBefore', r.interval_before, 'intervalAfter', r.interval_after, 'easeAfter', r.ease_after, 'stabilityAfter', r.stability_after, 'difficultyAfter', r.difficulty_after, 'ms', r.duration_ms)"
export const REVIEW_FROM = 'reviews r JOIN cards cd ON cd.id = r.card_id'
export const SESSION_DATA = `json_object('lesson', json(${lessonRef('s.lesson_id')}), 'start', s.started_at, 'end', s.ended_at, 'seconds', s.seconds, 'source', s.source)`

const put = (entity: string, key: string, data: string, from: string, where: string) =>
  `INSERT INTO sync_log (e, k, op, hlc, d) SELECT '${entity}', ${key}, 'put', sync_hlc(), ${data} FROM ${from} WHERE ${where} AND sync_applying() = 0
   ON CONFLICT (e, k) DO UPDATE SET op = excluded.op, hlc = excluded.hlc, d = excluded.d, sent = 0;`

const del = (entity: string, key: string) =>
  `INSERT INTO sync_log (e, k, op, hlc, d) SELECT '${entity}', ${key}, 'del', sync_hlc(), NULL WHERE ${key} IS NOT NULL AND sync_applying() = 0
   ON CONFLICT (e, k) DO UPDATE SET op = excluded.op, hlc = excluded.hlc, d = excluded.d, sent = 0;`

const addSyncId = (table: string) => `
  ALTER TABLE ${table} ADD COLUMN sync_id TEXT;
  UPDATE ${table} SET sync_id = ${NEW_ID} WHERE sync_id IS NULL;
  CREATE UNIQUE INDEX ${table}_sync_id ON ${table}(sync_id);`

const assignId = (table: string) => `UPDATE ${table} SET sync_id = ${NEW_ID} WHERE id = NEW.id AND sync_id IS NULL;`

export const SYNC_TRIGGERS_SQL = `
  DROP TABLE sync_log;
  DROP TABLE sync_tombstones;
  -- Uma linha por (entidade, chave) com a última operação e o seu carimbo: serve de fila de envio (sent = 0) e de
  -- "versão" da linha para decidir conflitos. Uma exclusão (op = 'del') permanece aqui como marca de exclusão.
  CREATE TABLE sync_log (
    seq  INTEGER PRIMARY KEY AUTOINCREMENT,
    e    TEXT NOT NULL,
    k    TEXT NOT NULL,
    op   TEXT NOT NULL CHECK (op IN ('put', 'del')),
    hlc  TEXT NOT NULL,
    d    TEXT,
    sent INTEGER NOT NULL DEFAULT 0,
    UNIQUE (e, k)
  );
  CREATE INDEX sync_log_pending ON sync_log(sent, seq);
  -- Operações recebidas que ainda não dá para aplicar (a aula, o baralho ou a carta citados não existem aqui ainda).
  CREATE TABLE sync_deferred (
    e   TEXT NOT NULL,
    k   TEXT NOT NULL,
    op  TEXT NOT NULL,
    hlc TEXT NOT NULL,
    d   TEXT,
    PRIMARY KEY (e, k)
  );
  ${addSyncId('notes')}
  ${addSyncId('decks')}
  ${addSyncId('cards')}
  ${addSyncId('reviews')}
  ${addSyncId('study_sessions')}

  -- Anotações (só de aulas de cursos do Drive)
  CREATE TRIGGER sync_note_ai AFTER INSERT ON notes BEGIN
    ${assignId('notes')}
    ${put('note', 'n.sync_id',
      NOTE_DATA,
      'notes n', `n.id = NEW.id AND ${inDriveCourse('n.lesson_id')}`)}
  END;
  CREATE TRIGGER sync_note_au AFTER UPDATE OF lesson_id, timestamp_sec, body_md, page, asset_path, updated_at ON notes BEGIN
    ${put('note', 'n.sync_id',
      NOTE_DATA,
      'notes n', `n.id = NEW.id AND n.sync_id IS NOT NULL AND ${inDriveCourse('n.lesson_id')}`)}
  END;
  CREATE TRIGGER sync_note_ad AFTER DELETE ON notes BEGIN
    ${del('note', 'OLD.sync_id')}
  END;

  -- Progresso das aulas (chave: curso|caminho; sem exclusão: sumir a aula não apaga o progresso do outro lado)
  CREATE TRIGGER sync_progress_ai AFTER INSERT ON lesson_progress BEGIN
    ${progress()}
  END;
  CREATE TRIGGER sync_progress_au AFTER UPDATE ON lesson_progress BEGIN
    ${progress()}
  END;

  -- Baralhos
  CREATE TRIGGER sync_deck_ai AFTER INSERT ON decks BEGIN
    ${assignId('decks')}
    ${deckPut()}
  END;
  CREATE TRIGGER sync_deck_au AFTER UPDATE OF title, description, course_id, options_json ON decks BEGIN
    ${deckPut()}
  END;
  CREATE TRIGGER sync_deck_ad AFTER DELETE ON decks BEGIN
    ${del('deck', 'OLD.sync_id')}
  END;

  -- Cartas: só o conteúdo. O agendamento (FSRS) é recalculado das revisões de cada lado.
  CREATE TRIGGER sync_card_ai AFTER INSERT ON cards BEGIN
    ${assignId('cards')}
    ${cardPut(CARD_DATA_V1)}
  END;
  CREATE TRIGGER sync_card_au AFTER UPDATE OF deck_id, front, back, lesson_id, timestamp_sec ON cards BEGIN
    ${cardPut(CARD_DATA_V1)}
  END;
  CREATE TRIGGER sync_card_ad AFTER DELETE ON cards BEGIN
    ${del('card', 'OLD.sync_id')}
  END;

  -- Revisões e sessões de estudo: imutáveis, só entram
  CREATE TRIGGER sync_review_ai AFTER INSERT ON reviews BEGIN
    ${assignId('reviews')}
    ${put('review', 'r.sync_id',
      REVIEW_DATA,
      REVIEW_FROM, 'r.id = NEW.id')}
  END;
  CREATE TRIGGER sync_session_ai AFTER INSERT ON study_sessions BEGIN
    ${assignId('study_sessions')}
    ${put('study_session', 's.sync_id',
      SESSION_DATA,
      'study_sessions s', 's.id = NEW.id')}
  END;
`

function progress(): string {
  return put('lesson_progress', PROGRESS_KEY, PROGRESS_DATA, PROGRESS_FROM, `p.lesson_id = NEW.lesson_id AND ${DRIVE}`)
}

function deckPut(): string {
  return put('deck', 'd.sync_id', DECK_DATA, 'decks d', 'd.id = NEW.id AND d.sync_id IS NOT NULL')
}

function cardPut(data: string): string {
  return put('card', 'cd.sync_id', data, CARD_FROM, 'cd.id = NEW.id AND cd.sync_id IS NOT NULL')
}

/**
 * Migração 20: a carta ganha `sched_base_json` (agendamento de partida, para cartas cujo estado não é explicado pelas
 * revisões, como as de um pacote importado) e os gatilhos de carta passam a enviá-lo no `put`.
 */
export const SYNC_CARD_BASE_SQL = `
  ALTER TABLE cards ADD COLUMN sched_base_json TEXT;
  DROP TRIGGER sync_card_ai;
  DROP TRIGGER sync_card_au;
  CREATE TRIGGER sync_card_ai AFTER INSERT ON cards BEGIN
    ${assignId('cards')}
    ${cardPut(CARD_DATA)}
  END;
  CREATE TRIGGER sync_card_au AFTER UPDATE OF deck_id, front, back, lesson_id, timestamp_sec ON cards BEGIN
    ${cardPut(CARD_DATA)}
  END;
`

/**
 * Carga inicial: dados que já existiam antes de ligar a sincronização não passaram pelos gatilhos. Cada linha ganha
 * uma operação com o carimbo da própria data de edição (assim o que é antigo não vence o que o outro lado editou depois).
 */
const stamp = (seconds: string) => `printf('%013d-0000-0000', COALESCE(${seconds}, 0) * 1000)`
const seed = (entity: string, key: string, data: string, from: string, where: string, seconds: string) =>
  `INSERT INTO sync_log (e, k, op, hlc, d) SELECT '${entity}', ${key}, 'put', ${stamp(seconds)}, ${data} FROM ${from}
   WHERE ${where} AND ${key} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sync_log x WHERE x.e = '${entity}' AND x.k = ${key});`

export const SYNC_SEED_SQL = [
  seed('deck', 'd.sync_id', DECK_DATA, 'decks d', '1', 'd.updated_at'),
  seed('card', 'cd.sync_id', CARD_DATA, CARD_FROM, '1', 'cd.updated_at'),
  seed('review', 'r.sync_id', REVIEW_DATA, REVIEW_FROM, '1', 'r.reviewed_at'),
  seed('note', 'n.sync_id', NOTE_DATA, 'notes n', inDriveCourse('n.lesson_id'), 'n.updated_at'),
  seed('lesson_progress', PROGRESS_KEY, PROGRESS_DATA, PROGRESS_FROM, DRIVE, 'p.last_watched_at'),
  seed('study_session', 's.sync_id', SESSION_DATA, 'study_sessions s', '1', 's.ended_at')
].join('\n')

/**
 * Imutáveis (revisões, sessões) guardam só o carimbo em `sync_log` depois de enviados; este SQL devolve o conteúdo a
 * partir das tabelas próprias (para reenviar o estado todo, ex.: depois de restaurar um backup) e descarta o que não existe mais.
 */
export const SYNC_REHYDRATE_SQL = `
  UPDATE sync_log SET d = (SELECT ${REVIEW_DATA} FROM ${REVIEW_FROM} WHERE r.sync_id = sync_log.k) WHERE e = 'review' AND op = 'put' AND d IS NULL;
  UPDATE sync_log SET d = (SELECT ${SESSION_DATA} FROM study_sessions s WHERE s.sync_id = sync_log.k) WHERE e = 'study_session' AND op = 'put' AND d IS NULL;
  DELETE FROM sync_log WHERE op = 'put' AND d IS NULL;
`
