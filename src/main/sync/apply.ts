import { normalizeDeckOptions, schedule, type Rating } from '@shared/srs'
import { compareHlc, isPlausibleHlc } from '@shared/hlc'
import { transaction, type Database } from '../db/database'
import { deckOptions } from '../db/flashcards'
import { baseToJson, captureSchedBase, parseBase, startState } from './schedule'
import { syncClock, withoutSyncLog, type SyncOp } from './state'

/** Operação recebida de outro dispositivo (mesmo formato do log, sem o `seq`). */
export type RemoteOp = Omit<SyncOp, 'seq'>

export interface ApplyResult {
  applied: number
  /** Já tínhamos essa versão (ou uma mais nova). */
  stale: number
  /** Citam algo que ainda não existe aqui (curso não importado, baralho que não chegou…); tentadas de novo depois. */
  deferred: number
  /** Recusadas por carimbo malformado ou com mais de 24 h de adiantamento (relógio errado no aparelho de origem). */
  rejected: number
}

type Row = Record<string, unknown>
type Outcome = 'applied' | 'deferred' | 'skipped'

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const obj = (v: unknown): Row | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null)

function lessonId(db: Database, ref: unknown): number | null {
  const r = obj(ref)
  if (!r || typeof r.c !== 'string' || typeof r.r !== 'string') return null
  const row = db
    .prepare('SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.root_path = ? AND l.rel_path = ?')
    .get(r.c, r.r) as { id: number } | undefined
  return row?.id ?? null
}

const idBySyncId = (db: Database, table: 'decks' | 'cards' | 'notes' | 'reviews' | 'study_sessions', syncId: unknown): number | null => {
  if (typeof syncId !== 'string') return null
  return (db.prepare(`SELECT id FROM ${table} WHERE sync_id = ?`).get(syncId) as { id: number } | undefined)?.id ?? null
}

/**
 * Refaz o agendamento da carta igual nos dois lados (sem o sorteio dos intervalos): parte do ponto de partida da carta
 * (`sched_base_json`; sem ele, carta nova) e repete as revisões posteriores a ele, em ordem.
 */
export function replayCard(db: Database, cardId: number): void {
  const card = db.prepare('SELECT deck_id AS deckId, sched_base_json AS base FROM cards WHERE id = ?').get(cardId) as { deckId: number; base: string | null } | undefined
  if (!card) return
  const base = parseBase(card.base)
  const reviews = db
    .prepare('SELECT reviewed_at AS at, rating FROM reviews WHERE card_id = ? AND reviewed_at > ? ORDER BY reviewed_at, sync_id')
    .all(cardId, base?.at ?? Number.NEGATIVE_INFINITY) as { at: number; rating: Rating }[]
  const options = deckOptions(db, card.deckId)
  let state = startState(base)
  for (const r of reviews) state = schedule(state, r.rating, r.at, { options, random: () => 0.5 })
  db.prepare(
    `UPDATE cards SET state = ?, step = ?, interval_days = ?, due = ?, reps = ?, lapses = ?, last_review_at = ?, stability = ?, difficulty = ? WHERE id = ?`
  ).run(state.state, state.step, state.intervalDays, state.due, state.reps, state.lapses, state.lastReviewAt, state.stability, state.difficulty, cardId)
}

/** Já sabemos que este item foi excluído (vale mais que qualquer coisa que dependa dele chegando depois). */
const wasDeleted = (db: Database, entity: string, key: unknown): boolean =>
  typeof key === 'string' && (db.prepare("SELECT 1 FROM sync_log WHERE e = ? AND k = ? AND op = 'del'").get(entity, key) as unknown) !== undefined

/** Opções do baralho vindas de fora: só o que o app entende, sempre dentro dos limites (nunca JSON cru de terceiros). */
const cleanDeckOptions = (raw: unknown): string => {
  try {
    return JSON.stringify(normalizeDeckOptions(typeof raw === 'string' && raw.length <= 4096 ? JSON.parse(raw) : {}))
  } catch {
    return JSON.stringify(normalizeDeckOptions({}))
  }
}

const APPLIERS: Record<string, (db: Database, op: RemoteOp) => Outcome> = {
  note(db, op) {
    const existing = idBySyncId(db, 'notes', op.k)
    if (op.op === 'del') {
      if (existing !== null) db.prepare('DELETE FROM notes WHERE id = ?').run(existing)
      return 'applied'
    }
    const d = obj(op.d)
    if (!d) return 'skipped'
    const lesson = lessonId(db, d.lesson)
    if (lesson === null) return 'deferred'
    const values = [lesson, num(d.ts), str(d.body) ?? '', num(d.page), str(d.asset), num(d.created) ?? 0, num(d.updated) ?? 0] as const
    if (existing === null) {
      db.prepare('INSERT INTO notes (lesson_id, timestamp_sec, body_md, page, asset_path, created_at, updated_at, sync_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...values, op.k)
    } else {
      db.prepare('UPDATE notes SET lesson_id = ?, timestamp_sec = ?, body_md = ?, page = ?, asset_path = ?, created_at = ?, updated_at = ? WHERE id = ?').run(...values, existing)
    }
    return 'applied'
  },

  lesson_progress(db, op) {
    const d = obj(op.d)
    if (op.op === 'del' || !d) return 'skipped' // o progresso nunca é apagado por sincronização
    const lesson = lessonId(db, d)
    if (lesson === null) return 'deferred'
    db.prepare(
      `INSERT INTO lesson_progress (lesson_id, position_sec, duration_sec, completed_at, favorite, last_watched_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (lesson_id) DO UPDATE SET position_sec = excluded.position_sec, duration_sec = excluded.duration_sec,
         completed_at = excluded.completed_at, favorite = excluded.favorite, last_watched_at = excluded.last_watched_at`
    ).run(lesson, num(d.pos) ?? 0, num(d.dur), num(d.done), num(d.fav) ? 1 : 0, num(d.last))
    return 'applied'
  },

  deck(db, op) {
    const existing = idBySyncId(db, 'decks', op.k)
    if (op.op === 'del') {
      if (existing !== null) db.prepare('DELETE FROM decks WHERE id = ?').run(existing)
      return 'applied'
    }
    const d = obj(op.d)
    if (!d) return 'skipped'
    const course = typeof d.course === 'string' ? ((db.prepare('SELECT id FROM courses WHERE root_path = ?').get(d.course) as { id: number } | undefined)?.id ?? null) : null
    const values = [str(d.title) ?? '', str(d.description) ?? '', course, cleanDeckOptions(d.options), num(d.created) ?? 0, num(d.updated) ?? 0] as const
    if (existing === null) {
      db.prepare('INSERT INTO decks (title, description, course_id, options_json, created_at, updated_at, sync_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...values, op.k)
    } else {
      db.prepare('UPDATE decks SET title = ?, description = ?, course_id = ?, options_json = ?, created_at = ?, updated_at = ? WHERE id = ?').run(...values, existing)
    }
    return 'applied'
  },

  card(db, op) {
    const existing = idBySyncId(db, 'cards', op.k)
    if (op.op === 'del') {
      if (existing !== null) db.prepare('DELETE FROM cards WHERE id = ?').run(existing)
      return 'applied'
    }
    const d = obj(op.d)
    if (!d) return 'skipped'
    const deck = idBySyncId(db, 'decks', d.deck)
    if (deck === null) return wasDeleted(db, 'deck', d.deck) ? 'skipped' : 'deferred'
    const lesson = d.lesson ? lessonId(db, d.lesson) : null // sem a aula aqui, a carta vem solta (o vínculo é só um atalho)
    const values = [deck, str(d.front) ?? '', str(d.back) ?? '', lesson, num(d.ts), num(d.created) ?? 0, num(d.updated) ?? 0] as const
    if (existing === null) {
      db.prepare('INSERT INTO cards (deck_id, front, back, lesson_id, timestamp_sec, created_at, updated_at, sync_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...values, op.k)
    } else {
      db.prepare('UPDATE cards SET deck_id = ?, front = ?, back = ?, lesson_id = ?, timestamp_sec = ?, created_at = ?, updated_at = ? WHERE id = ?').run(...values, existing)
    }
    // Ponto de partida do agendamento (carta importada): igual nos dois lados, e as revisões já aqui são repetidas a partir dele.
    const base = parseBase(d.base)
    if (base) {
      const id = existing ?? idBySyncId(db, 'cards', op.k)!
      const current = (db.prepare('SELECT sched_base_json AS base FROM cards WHERE id = ?').get(id) as { base: string | null }).base
      if (current !== baseToJson(base)) {
        db.prepare('UPDATE cards SET sched_base_json = ? WHERE id = ?').run(baseToJson(base), id)
        replayCard(db, id)
      }
    }
    return 'applied'
  },

  review(db, op) {
    if (op.op === 'del') return 'skipped'
    if (idBySyncId(db, 'reviews', op.k) !== null) return 'applied' // imutável: já está aqui
    const d = obj(op.d)
    if (!d) return 'skipped'
    const card = idBySyncId(db, 'cards', d.card)
    if (card === null) return wasDeleted(db, 'card', d.card) ? 'skipped' : 'deferred'
    // Carta com estado que as revisões não explicam (importada): fixa o ponto de partida antes de a revisão entrar.
    captureSchedBase(db, card)
    db.prepare(
      `INSERT INTO reviews (card_id, reviewed_at, rating, state_before, interval_before, interval_after, ease_after, duration_ms,
         stability_after, difficulty_after, sync_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(card, num(d.at) ?? 0, num(d.rating) ?? 3, str(d.stateBefore) ?? 'new', num(d.intervalBefore) ?? 0, num(d.intervalAfter) ?? 0, num(d.easeAfter) ?? 2.5, num(d.ms) ?? 0, num(d.stabilityAfter), num(d.difficultyAfter), op.k)
    // Histórico completo (nenhuma resposta antiga fora da tabela): refaz o agendamento igual nos dois lados.
    replayCard(db, card)
    return 'applied'
  },

  study_session(db, op) {
    if (op.op === 'del') return 'skipped'
    if (idBySyncId(db, 'study_sessions', op.k) !== null) return 'applied'
    const d = obj(op.d)
    if (!d) return 'skipped'
    db.prepare('INSERT INTO study_sessions (lesson_id, started_at, ended_at, seconds, source, sync_id) VALUES (?, ?, ?, ?, ?, ?)').run(
      d.lesson ? lessonId(db, d.lesson) : null, num(d.start) ?? 0, num(d.end) ?? 0, num(d.seconds) ?? 0, str(d.source), op.k
    )
    return 'applied'
  }
}

/** Entidades em que o mais recente vence; as outras (revisões, sessões) só se somam. */
const IMMUTABLE = new Set(['review', 'study_session'])

function record(db: Database, op: RemoteOp): void {
  // Imutáveis só precisam do carimbo: o conteúdo já está na tabela própria (docs/SYNC.md §9).
  const keep = IMMUTABLE.has(op.e) ? null : op.d
  db.prepare(
    `INSERT INTO sync_log (e, k, op, hlc, d, sent) VALUES (?, ?, ?, ?, ?, 1)
     ON CONFLICT (e, k) DO UPDATE SET op = excluded.op, hlc = excluded.hlc, d = excluded.d, sent = 1`
  ).run(op.e, op.k, op.op, op.hlc, keep === null ? null : JSON.stringify(keep))
}

/** Uma exclusão de baralho/carta torna inúteis as cartas/revisões adiadas que dependiam dele (nunca poderiam ser aplicadas). */
function dropDependentsOf(db: Database, op: RemoteOp): void {
  if (op.op !== 'del') return
  if (op.e === 'deck') {
    db.prepare(
      `DELETE FROM sync_deferred WHERE e = 'review' AND json_extract(d, '$.card') IN (SELECT k FROM sync_deferred WHERE e = 'card' AND json_extract(d, '$.deck') = ?)`
    ).run(op.k)
    db.prepare("DELETE FROM sync_deferred WHERE e = 'card' AND json_extract(d, '$.deck') = ?").run(op.k)
  } else if (op.e === 'card') {
    db.prepare("DELETE FROM sync_deferred WHERE e = 'review' AND json_extract(d, '$.card') = ?").run(op.k)
  }
}

function applyOne(db: Database, op: RemoteOp, reapply: boolean): 'applied' | 'stale' | 'deferred' {
  const apply = APPLIERS[op.e]
  if (!apply) return 'stale' // entidade de uma versão mais nova do protocolo: ignorada
  const version = db.prepare('SELECT hlc FROM sync_log WHERE e = ? AND k = ?').get(op.e, op.k) as { hlc: string } | undefined
  // `reapply` (operações adiadas que eram versão gravada): o mesmo carimbo vale de novo, pois a linha pode ter saído daqui.
  if (!IMMUTABLE.has(op.e) && version && compareHlc(version.hlc, op.hlc) >= (reapply ? 1 : 0)) return 'stale'

  const outcome = apply(db, op)
  if (outcome === 'deferred') {
    db.prepare(
      `INSERT INTO sync_deferred (e, k, op, hlc, d) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (e, k) DO UPDATE SET op = excluded.op, hlc = excluded.hlc, d = excluded.d WHERE excluded.hlc > sync_deferred.hlc`
    ).run(op.e, op.k, op.op, op.hlc, op.d === null ? null : JSON.stringify(op.d))
    return 'deferred'
  }
  if (outcome === 'applied') {
    db.prepare('DELETE FROM sync_deferred WHERE e = ? AND k = ?').run(op.e, op.k)
    dropDependentsOf(db, op)
    record(db, op)
    return 'applied'
  }
  db.prepare('DELETE FROM sync_deferred WHERE e = ? AND k = ?').run(op.e, op.k) // 'skipped': nunca será aplicável
  return 'stale'
}

/**
 * Aplica operações vindas de outros dispositivos, tudo numa transação e sem gerar eco no log.
 * Carimbo malformado ou além de `HLC_MAX_DRIFT_MS` no futuro é recusado (e contado em `rejected`): nunca adianta o relógio.
 */
export function applyRemoteOps(db: Database, ops: RemoteOp[], options: { now?: () => number; reapply?: boolean } = {}): ApplyResult {
  const clock = syncClock(db)
  const now = (options.now ?? Date.now)()
  const result: ApplyResult = { applied: 0, stale: 0, deferred: 0, rejected: 0 }
  const valid = ops.filter((op) => isPlausibleHlc(op.hlc, now))
  result.rejected = ops.length - valid.length
  // Ordem estável: o mais antigo primeiro (uma carta antes das suas revisões, um baralho antes das cartas).
  const sorted = valid.sort((a, b) => compareHlc(a.hlc, b.hlc))
  withoutSyncLog(db, () =>
    transaction(db, () => {
      for (const op of sorted) {
        clock.observe(op.hlc)
        result[applyOne(db, op, options.reapply ?? false)]++
      }
    })
  )
  return result
}

/** Tenta de novo as operações que esperavam algo que ainda não existia (depois de importar ou revalidar um curso). */
export function retryDeferred(db: Database): ApplyResult {
  const rows = db.prepare('SELECT e, k, op, hlc, d FROM sync_deferred ORDER BY hlc').all() as {
    e: string
    k: string
    op: 'put' | 'del'
    hlc: string
    d: string | null
  }[]
  if (rows.length === 0) return { applied: 0, stale: 0, deferred: 0, rejected: 0 }
  // Várias passadas: a carta depende do baralho, a revisão da carta.
  const total: ApplyResult = { applied: 0, stale: 0, deferred: 0, rejected: 0 }
  let pending = rows.map((r) => ({ ...r, d: r.d === null ? null : (JSON.parse(r.d) as unknown) }))
  for (let pass = 0; pass < 4 && pending.length > 0; pass++) {
    const r = applyRemoteOps(db, pending, { reapply: true })
    total.applied += r.applied
    total.stale += r.stale
    if (r.applied === 0) break
    pending = (db.prepare('SELECT e, k, op, hlc, d FROM sync_deferred ORDER BY hlc').all() as typeof rows).map((x) => ({ ...x, d: x.d === null ? null : (JSON.parse(x.d) as unknown) }))
  }
  total.deferred = (db.prepare('SELECT COUNT(*) AS n FROM sync_deferred').get() as { n: number }).n
  return total
}
