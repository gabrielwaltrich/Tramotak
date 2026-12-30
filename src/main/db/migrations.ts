import { SYNC_CARD_BASE_SQL, SYNC_TRIGGERS_SQL } from './syncTriggers'
/**
 * Migrations em ordem. A versão aplicada fica em `PRAGMA user_version`.
 * Nunca edite uma migration já publicada: crie uma nova no fim da lista.
 */
export const MIGRATIONS: string[] = [
  /* 1 — biblioteca, progresso, anotações e sessões de estudo */ `
  CREATE TABLE courses (
    id             INTEGER PRIMARY KEY,
    title          TEXT    NOT NULL,
    description    TEXT    NOT NULL DEFAULT '',
    root_path      TEXT    NOT NULL,
    structure      TEXT    NOT NULL CHECK (structure IN ('flat', 'modules', 'submodules')),
    numbering      TEXT    NOT NULL CHECK (numbering IN ('dot', 'dash', 'none')),
    cover_path     TEXT,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    last_opened_at INTEGER
  );

  CREATE TABLE modules (
    id        INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES modules(id) ON DELETE CASCADE,
    title     TEXT    NOT NULL,
    rel_path  TEXT    NOT NULL,
    position  INTEGER NOT NULL
  );
  CREATE INDEX modules_course ON modules(course_id, parent_id, position);

  CREATE TABLE lessons (
    id           INTEGER PRIMARY KEY,
    course_id    INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    module_id    INTEGER REFERENCES modules(id) ON DELETE CASCADE, -- NULL = aula na raiz do curso
    title        TEXT    NOT NULL,
    rel_path     TEXT    NOT NULL,
    kind         TEXT    NOT NULL CHECK (kind IN ('video', 'text', 'document')),
    duration_sec REAL,
    position     INTEGER NOT NULL,
    file_size    INTEGER NOT NULL,
    mtime_ms     INTEGER NOT NULL,
    UNIQUE (course_id, rel_path)
  );
  CREATE INDEX lessons_module ON lessons(course_id, module_id, position);

  CREATE TABLE lesson_assets (
    id        INTEGER PRIMARY KEY,
    lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    kind      TEXT    NOT NULL CHECK (kind IN ('subtitle', 'attachment')),
    rel_path  TEXT    NOT NULL,
    lang      TEXT
  );
  CREATE INDEX lesson_assets_lesson ON lesson_assets(lesson_id);

  CREATE TABLE lesson_progress (
    lesson_id       INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    position_sec    REAL    NOT NULL DEFAULT 0,
    duration_sec    REAL,
    completed_at    INTEGER,
    favorite        INTEGER NOT NULL DEFAULT 0,
    last_watched_at INTEGER
  );
  CREATE INDEX lesson_progress_recent ON lesson_progress(last_watched_at);

  CREATE TABLE notes (
    id            INTEGER PRIMARY KEY,
    lesson_id     INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    timestamp_sec REAL,
    body_md       TEXT    NOT NULL,
    created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX notes_lesson ON notes(lesson_id, timestamp_sec);

  CREATE TABLE study_sessions (
    id         INTEGER PRIMARY KEY,
    lesson_id  INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
    started_at INTEGER NOT NULL,
    ended_at   INTEGER NOT NULL,
    seconds    INTEGER NOT NULL
  );
  CREATE INDEX study_sessions_day ON study_sessions(started_at);

  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );
  `,
  /* 2 — estrutura escolhida no import (inclui 'auto'), usada ao revalidar */ `
  ALTER TABLE courses ADD COLUMN scan_structure TEXT NOT NULL DEFAULT 'auto'
    CHECK (scan_structure IN ('auto', 'flat', 'modules', 'submodules'));
  `,
  /* 3 — busca global (FTS5). rowid = id * 8 + tipo: 1 curso, 2 módulo, 3 aula, 4 anotação */ `
  CREATE VIRTUAL TABLE search_index USING fts5(
    title, body,
    tokenize = 'unicode61 remove_diacritics 2'
  );

  CREATE TRIGGER search_course_ai AFTER INSERT ON courses BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 1, new.title, new.description);
  END;
  CREATE TRIGGER search_course_au AFTER UPDATE OF title, description ON courses BEGIN
    UPDATE search_index SET title = new.title, body = new.description WHERE rowid = new.id * 8 + 1;
  END;
  CREATE TRIGGER search_course_ad AFTER DELETE ON courses BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 1;
  END;

  CREATE TRIGGER search_module_ai AFTER INSERT ON modules BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 2, new.title, '');
  END;
  CREATE TRIGGER search_module_au AFTER UPDATE OF title ON modules BEGIN
    UPDATE search_index SET title = new.title WHERE rowid = new.id * 8 + 2;
  END;
  CREATE TRIGGER search_module_ad AFTER DELETE ON modules BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 2;
  END;

  CREATE TRIGGER search_lesson_ai AFTER INSERT ON lessons BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 3, new.title, '');
  END;
  CREATE TRIGGER search_lesson_au AFTER UPDATE OF title ON lessons BEGIN
    UPDATE search_index SET title = new.title WHERE rowid = new.id * 8 + 3;
  END;
  CREATE TRIGGER search_lesson_ad AFTER DELETE ON lessons BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 3;
  END;

  CREATE TRIGGER search_note_ai AFTER INSERT ON notes BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 4, '', new.body_md);
  END;
  CREATE TRIGGER search_note_au AFTER UPDATE OF body_md ON notes BEGIN
    UPDATE search_index SET body = new.body_md WHERE rowid = new.id * 8 + 4;
  END;
  CREATE TRIGGER search_note_ad AFTER DELETE ON notes BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 4;
  END;

  INSERT INTO search_index (rowid, title, body) SELECT id * 8 + 1, title, description FROM courses;
  INSERT INTO search_index (rowid, title, body) SELECT id * 8 + 2, title, '' FROM modules;
  INSERT INTO search_index (rowid, title, body) SELECT id * 8 + 3, title, '' FROM lessons;
  INSERT INTO search_index (rowid, title, body) SELECT id * 8 + 4, '', body_md FROM notes;
  `,
  /* 4 — flashcards com repetição espaçada (SM-2). Cards entram na busca com tipo 5. */ `
  CREATE TABLE decks (
    id          INTEGER PRIMARY KEY,
    title       TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    course_id   INTEGER REFERENCES courses(id) ON DELETE SET NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TABLE cards (
    id             INTEGER PRIMARY KEY,
    deck_id        INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    front          TEXT    NOT NULL,
    back           TEXT    NOT NULL DEFAULT '',
    lesson_id      INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
    timestamp_sec  REAL,
    state          TEXT    NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'learning', 'review', 'relearning')),
    step           INTEGER NOT NULL DEFAULT 0,
    interval_days  REAL    NOT NULL DEFAULT 0,
    ease           REAL    NOT NULL DEFAULT 2.5,
    due            INTEGER NOT NULL DEFAULT 0,
    reps           INTEGER NOT NULL DEFAULT 0,
    lapses         INTEGER NOT NULL DEFAULT 0,
    last_review_at INTEGER,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX cards_queue ON cards(deck_id, state, due);
  CREATE INDEX cards_lesson ON cards(lesson_id);

  CREATE TABLE reviews (
    id              INTEGER PRIMARY KEY,
    card_id         INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    reviewed_at     INTEGER NOT NULL,
    rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    state_before    TEXT    NOT NULL,
    interval_before REAL    NOT NULL,
    interval_after  REAL    NOT NULL,
    ease_after      REAL    NOT NULL,
    duration_ms     INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX reviews_card ON reviews(card_id, reviewed_at);
  CREATE INDEX reviews_day ON reviews(reviewed_at);

  CREATE TRIGGER search_card_ai AFTER INSERT ON cards BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 5, new.front, new.back);
  END;
  CREATE TRIGGER search_card_au AFTER UPDATE OF front, back ON cards BEGIN
    UPDATE search_index SET title = new.front, body = new.back WHERE rowid = new.id * 8 + 5;
  END;
  CREATE TRIGGER search_card_ad AFTER DELETE ON cards BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 5;
  END;
  `,
  /* 5 — planner: tarefas com agenda, prazo e quadro kanban */ `
  CREATE TABLE tasks (
    id             INTEGER PRIMARY KEY,
    title          TEXT    NOT NULL,
    description    TEXT    NOT NULL DEFAULT '',
    status         TEXT    NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
    position       REAL    NOT NULL DEFAULT 0,             -- ordem dentro da coluna do kanban
    scheduled_date TEXT,                                   -- 'AAAA-MM-DD', dia local
    scheduled_time TEXT,                                   -- 'HH:MM', só com data
    duration_min   INTEGER,
    due_date       TEXT,                                   -- prazo, 'AAAA-MM-DD'
    course_id      INTEGER REFERENCES courses(id) ON DELETE SET NULL,
    lesson_id      INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
    completed_at   INTEGER,
    notified_at    INTEGER,                                -- aviso de início do bloco já enviado
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX tasks_board ON tasks(status, position);
  CREATE INDEX tasks_scheduled ON tasks(scheduled_date);
  CREATE INDEX tasks_due ON tasks(due_date);
  `,
  /* 6 — bancos de questões e simulados. Tentativas guardam cópia das questões (notas não mudam ao editar). */ `
  CREATE TABLE question_banks (
    id          INTEGER PRIMARY KEY,
    title       TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TABLE questions (
    id          INTEGER PRIMARY KEY,
    bank_id     INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
    type        TEXT    NOT NULL CHECK (type IN ('single', 'multiple', 'truefalse', 'short', 'essay')),
    statement   TEXT    NOT NULL,
    options_json TEXT   NOT NULL DEFAULT '[]',
    key_json    TEXT    NOT NULL,
    explanation TEXT    NOT NULL DEFAULT '',
    topic       TEXT    NOT NULL DEFAULT '',
    difficulty  INTEGER NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
    points      REAL    NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX questions_bank ON questions(bank_id, topic);

  CREATE TABLE exams (
    id             INTEGER PRIMARY KEY,
    bank_id        INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
    title          TEXT    NOT NULL,
    settings_json  TEXT    NOT NULL,
    selection_json TEXT    NOT NULL,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TABLE attempts (
    id              INTEGER PRIMARY KEY,
    exam_id         INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    status          TEXT    NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
    started_at      INTEGER NOT NULL,
    submitted_at    INTEGER,
    time_limit_sec  INTEGER,
    settings_json   TEXT    NOT NULL,
    questions_json  TEXT    NOT NULL,   -- cópia das questões, na ordem da prova e com alternativas já embaralhadas
    score           REAL,
    max_score       REAL    NOT NULL,
    focus_losses    INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX attempts_exam ON attempts(exam_id, started_at);

  CREATE TABLE attempt_answers (
    attempt_id  INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL,       -- id da questão no momento da prova (sem FK: a cópia vale)
    answer_json TEXT,
    marked      INTEGER NOT NULL DEFAULT 0,
    correct     INTEGER,                -- NULL = pendente (dissertativa) ou sem resposta ainda
    points      REAL    NOT NULL DEFAULT 0,
    answered_at INTEGER,
    PRIMARY KEY (attempt_id, question_id)
  );

  CREATE TRIGGER search_question_ai AFTER INSERT ON questions BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 6, new.statement, new.explanation);
  END;
  CREATE TRIGGER search_question_au AFTER UPDATE OF statement, explanation ON questions BEGIN
    UPDATE search_index SET title = new.statement, body = new.explanation WHERE rowid = new.id * 8 + 6;
  END;
  CREATE TRIGGER search_question_ad AFTER DELETE ON questions BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 6;
  END;
  `,
  /* 7 — cadernos (páginas com blocos) e mapas mentais. Busca: páginas tipo 7, mapas tipo 0. */ `
  CREATE TABLE notebooks (
    id         INTEGER PRIMARY KEY,
    title      TEXT    NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TABLE notebook_pages (
    id          INTEGER PRIMARY KEY,
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    title       TEXT    NOT NULL DEFAULT '',
    position    INTEGER NOT NULL,
    blocks_json TEXT    NOT NULL DEFAULT '[]',
    plain_text  TEXT    NOT NULL DEFAULT '',   -- texto dos blocos, mantido pelo app para a busca
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX notebook_pages_order ON notebook_pages(notebook_id, position);

  CREATE TABLE mindmaps (
    id         INTEGER PRIMARY KEY,
    title      TEXT    NOT NULL,
    data_json  TEXT    NOT NULL,
    plain_text TEXT    NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TRIGGER search_page_ai AFTER INSERT ON notebook_pages BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8 + 7, new.title, new.plain_text);
  END;
  CREATE TRIGGER search_page_au AFTER UPDATE OF title, plain_text ON notebook_pages BEGIN
    UPDATE search_index SET title = new.title, body = new.plain_text WHERE rowid = new.id * 8 + 7;
  END;
  CREATE TRIGGER search_page_ad AFTER DELETE ON notebook_pages BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8 + 7;
  END;

  CREATE TRIGGER search_mindmap_ai AFTER INSERT ON mindmaps BEGIN
    INSERT INTO search_index (rowid, title, body) VALUES (new.id * 8, new.title, new.plain_text);
  END;
  CREATE TRIGGER search_mindmap_au AFTER UPDATE OF title, plain_text ON mindmaps BEGIN
    UPDATE search_index SET title = new.title, body = new.plain_text WHERE rowid = new.id * 8;
  END;
  CREATE TRIGGER search_mindmap_ad AFTER DELETE ON mindmaps BEGIN
    DELETE FROM search_index WHERE rowid = old.id * 8;
  END;
  `,
  /* 8 — vídeos convertidos (cópia na pasta do app) e transcrições. O texto falado entra na busca da aula. */ `
  ALTER TABLE lessons ADD COLUMN converted_file TEXT;      -- nome do arquivo em <dados do app>/converted
  ALTER TABLE lessons ADD COLUMN converted_at INTEGER;

  CREATE TABLE transcripts (
    lesson_id     INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    provider      TEXT    NOT NULL,
    model         TEXT    NOT NULL,
    language      TEXT    NOT NULL,
    segments_json TEXT    NOT NULL,
    text          TEXT    NOT NULL,
    created_at    INTEGER NOT NULL DEFAULT (unixepoch())
  );

  CREATE TRIGGER search_transcript_ai AFTER INSERT ON transcripts BEGIN
    UPDATE search_index SET body = new.text WHERE rowid = new.lesson_id * 8 + 3;
  END;
  CREATE TRIGGER search_transcript_au AFTER UPDATE OF text ON transcripts BEGIN
    UPDATE search_index SET body = new.text WHERE rowid = new.lesson_id * 8 + 3;
  END;
  CREATE TRIGGER search_transcript_ad AFTER DELETE ON transcripts BEGIN
    UPDATE search_index SET body = '' WHERE rowid = old.lesson_id * 8 + 3;
  END;
  `,
  /* 9 — conversa com a IA sobre cada aula (mensagens em JSON; some junto com a aula) */ `
  CREATE TABLE ai_chats (
    lesson_id     INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    messages_json TEXT    NOT NULL DEFAULT '[]',
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
  );
  `,
  /* 10 — regras de nomes por curso (JSON; NULL = títulos como antes) */ `
  ALTER TABLE courses ADD COLUMN title_rules TEXT;
  `,
  /* 11 — FSRS (memória das cartas, opções por baralho) e plano de estudos por curso.
     A memória das cartas já estudadas é calculada pelo app a partir do histórico (ensureMemoryStates). */ `
  ALTER TABLE cards ADD COLUMN stability REAL;
  ALTER TABLE cards ADD COLUMN difficulty REAL;
  ALTER TABLE reviews ADD COLUMN stability_after REAL;
  ALTER TABLE reviews ADD COLUMN difficulty_after REAL;
  ALTER TABLE decks ADD COLUMN options_json TEXT NOT NULL DEFAULT '{}';

  CREATE TABLE study_plans (
    id            INTEGER PRIMARY KEY,
    course_id     INTEGER NOT NULL UNIQUE REFERENCES courses(id) ON DELETE CASCADE,
    settings_json TEXT    NOT NULL,
    created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    replanned_at  INTEGER
  );

  -- Tarefas geradas pelo plano: uma por dia, com as aulas daquele dia.
  ALTER TABLE tasks ADD COLUMN plan_id INTEGER REFERENCES study_plans(id) ON DELETE CASCADE;
  CREATE INDEX tasks_plan ON tasks(plan_id, scheduled_date);

  CREATE TABLE plan_lessons (
    task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    PRIMARY KEY (task_id, lesson_id)
  );
  CREATE INDEX plan_lessons_lesson ON plan_lessons(lesson_id);
  `,
  /* 12 — revisão pós-aula: as perguntas geradas e as respostas da última revisão de cada aula */ `
  CREATE TABLE lesson_reviews (
    lesson_id      INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    questions_json TEXT    NOT NULL,
    answers_json   TEXT    NOT NULL DEFAULT '[]',
    total          INTEGER NOT NULL,
    correct        INTEGER,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    finished_at    INTEGER
  );
  `,
  /* 13 — PDFs no leitor do app: anotações com página (e de qual anexo PDF, se não for a própria aula) e grifos.
     O anexo é guardado pelo caminho dentro do curso, não pelo id: reescanear o curso recria os anexos.
     Nas aulas em PDF, lesson_progress.position_sec guarda a última página lida. */ `
  ALTER TABLE notes ADD COLUMN page INTEGER;
  ALTER TABLE notes ADD COLUMN asset_path TEXT;

  CREATE TABLE pdf_highlights (
    id         INTEGER PRIMARY KEY,
    lesson_id  INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    asset_path TEXT, -- caminho do anexo no curso; NULL = o PDF da própria aula
    page       INTEGER NOT NULL,
    rects_json TEXT    NOT NULL, -- retângulos em fração da página (0 a 1), valem em qualquer zoom
    text       TEXT    NOT NULL,
    color      TEXT    NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pdf_highlights_lesson ON pdf_highlights(lesson_id, asset_path, page);
  `,
  /* 14 — Pomodoro: sessões de estudo de blocos de foco (o que o app não mediu por vídeo, PDF ou flashcards). */ `
  ALTER TABLE study_sessions ADD COLUMN source TEXT; -- NULL = medido pelo app; 'pomodoro' = bloco de foco
  CREATE INDEX study_sessions_time ON study_sessions(ended_at);
  `,
  /* 15 — conversa com a IA sobre o curso inteiro: trechos pesquisáveis do material das aulas (transcrição, legenda,
     texto, PDF), refeitos quando o material muda (`chunk_sources.version`), e as conversas por curso. */ `
  CREATE VIRTUAL TABLE course_chunks USING fts5(
    text,
    lesson_id UNINDEXED,
    start_sec UNINDEXED, -- segundo do vídeo (transcrição/legenda)
    page UNINDEXED,      -- página (PDF)
    tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE TABLE chunk_sources (
    lesson_id INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    kind      TEXT    NOT NULL,
    version   TEXT    NOT NULL
  );
  CREATE TRIGGER chunk_sources_ad AFTER DELETE ON chunk_sources BEGIN
    DELETE FROM course_chunks WHERE lesson_id = old.lesson_id;
  END;

  CREATE TABLE course_chats (
    course_id     INTEGER PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
    messages_json TEXT    NOT NULL DEFAULT '[]',
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
  );
  `,
  /* 16 — capa personalizada do curso: a imagem (já reduzida) fica no banco, então vai junto no backup. */ `
  ALTER TABLE courses ADD COLUMN cover_image BLOB;
  `,
  /* 17 — cursos que moram no Google Drive: `courses.root_path` vira 'gdrive:<id da pasta>' e cada arquivo guarda o id
     no Drive (com tamanho e data, para saber se o cache local ainda vale). */ `
  CREATE TABLE remote_files (
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    rel_path  TEXT    NOT NULL,
    file_id   TEXT    NOT NULL,
    size      INTEGER NOT NULL DEFAULT 0,
    version   TEXT    NOT NULL DEFAULT '', -- md5 ou data de modificação
    PRIMARY KEY (course_id, rel_path)
  );
  `,
  /* 18 — sincronização com outros dispositivos (docs/SYNC.md): operações ainda não enviadas, exclusões lembradas,
     posição já lida do log de cada outro dispositivo e dispositivos vistos. */ `
  CREATE TABLE sync_log (
    seq  INTEGER PRIMARY KEY AUTOINCREMENT,
    e    TEXT NOT NULL,           -- entidade (note, card, review…)
    k    TEXT NOT NULL,           -- sync_id da linha
    op   TEXT NOT NULL CHECK (op IN ('put', 'del')),
    hlc  TEXT NOT NULL,
    d    TEXT                     -- JSON da linha (put)
  );
  CREATE TABLE sync_tombstones (
    e   TEXT NOT NULL,
    k   TEXT NOT NULL,
    hlc TEXT NOT NULL,
    PRIMARY KEY (e, k)
  );
  CREATE TABLE sync_cursors (
    device_id TEXT NOT NULL,
    file      TEXT NOT NULL,
    position  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (device_id, file)
  );
  CREATE TABLE sync_devices (
    device_id  TEXT PRIMARY KEY,
    nickname   TEXT NOT NULL DEFAULT '',
    protocol   INTEGER NOT NULL DEFAULT 1,
    last_seen  INTEGER
  );
  `,
  /* 19 — gatilhos de sync (db/syncTriggers.ts): `sync_id` nas tabelas sincronizáveis e registro das mudanças. */
  SYNC_TRIGGERS_SQL,
  /* 20 — ponto de partida do agendamento da carta (cartas importadas com estado sem revisões que o expliquem). */
  SYNC_CARD_BASE_SQL,
  /* 21 — vocabulário: palavras novas guardadas durante o estudo, com a frase em que apareceram. */ `
  CREATE TABLE words (
    id            INTEGER PRIMARY KEY,
    word          TEXT    NOT NULL,
    word_key      TEXT    NOT NULL UNIQUE,  -- em minúsculas: a mesma palavra é guardada uma vez
    meaning       TEXT    NOT NULL DEFAULT '',
    sentence      TEXT    NOT NULL DEFAULT '',
    lesson_id     INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
    timestamp_sec REAL,
    learned       INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL DEFAULT (unixepoch())
  );
  `,
  /* 22 — cursos importados antes da 0.10.0 tinham o áudio como documento ("abra no aplicativo do sistema"): vira aula
     que toca no player, como nas importações novas. */ `
  UPDATE lessons SET kind = 'video'
   WHERE kind = 'document' AND (rel_path LIKE '%.mp3' OR rel_path LIKE '%.m4a' OR rel_path LIKE '%.wav' OR rel_path LIKE '%.ogg'
      OR rel_path LIKE '%.opus' OR rel_path LIKE '%.flac' OR rel_path LIKE '%.aac');
  `,
  /* 23 — vocabulário: a tradução fica separada do que a pessoa entendeu, e palavra de PDF guarda a página. */ `
  ALTER TABLE words ADD COLUMN translation TEXT NOT NULL DEFAULT '';
  ALTER TABLE words ADD COLUMN page INTEGER;
  ALTER TABLE words ADD COLUMN asset_path TEXT;
  `,
  /* 24 — lixeira de anotações. Tabela à parte: a nota apagada sai de `notes` (busca e sincronização tratam como
     exclusão) e volta como nova se for restaurada. Removida a aula ou o curso, a lixeira deles vai junto. */ `
  CREATE TABLE deleted_notes (
    id            INTEGER PRIMARY KEY,
    lesson_id     INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    timestamp_sec REAL,
    page          INTEGER,
    asset_path    TEXT,
    body_md       TEXT    NOT NULL,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    deleted_at    INTEGER NOT NULL
  );
  `
]
