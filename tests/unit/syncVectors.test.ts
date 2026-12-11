import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { applyRemoteOps, type RemoteOp } from '../../src/main/sync/apply'

/**
 * Vetores compartilhados com o app Android (tests/sync-vectors): as mesmas sequências de operações têm de dar o mesmo
 * estado nos dois lados, em qualquer ordem de chegada e aplicadas mais de uma vez.
 */
interface Vector {
  /** Relógio de quem aplica (ms); sem isso, o relógio real. */
  now?: number
  seed: { courses: { root: string; lessons: string[] }[] }
  scenarios: {
    name: string
    ops: RemoteOp[]
    expect: { notes?: Record<string, unknown>[]; lesson_progress?: Record<string, unknown>[]; cards?: Record<string, unknown>[]; rejected?: number }
  }[]
}

const DIR = join(__dirname, '..', 'sync-vectors')

function build(seed: Vector['seed']) {
  const db = openDatabase(':memory:')
  for (const c of seed.courses) {
    const id = Number(db.prepare("INSERT INTO courses (title, root_path, structure, numbering) VALUES ('C', ?, 'flat', 'dot')").run(c.root).lastInsertRowid)
    c.lessons.forEach((rel, i) => db.prepare("INSERT INTO lessons (course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (?, 'A', ?, 'video', ?, 1, 1)").run(id, rel, i))
  }
  return db
}

function state(db: ReturnType<typeof openDatabase>) {
  return {
    notes: db.prepare('SELECT sync_id, body_md, timestamp_sec FROM notes ORDER BY sync_id').all(),
    cards: db.prepare('SELECT state, reps, lapses FROM cards ORDER BY sync_id').all(),
    lesson_progress: db
      .prepare('SELECT l.rel_path AS rel, p.position_sec, p.completed_at, p.favorite FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id ORDER BY l.rel_path')
      .all()
  }
}

describe.each(readdirSync(DIR).filter((f) => f.endsWith('.json')))('vetores de sync: %s', (file) => {
  const vector = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as Vector
  it.each(vector.scenarios)('$name', ({ ops, expect: want }) => {
    for (const order of [ops, [...ops].reverse()]) {
      const db = build(vector.seed)
      const options = vector.now === undefined ? {} : { now: () => vector.now! }
      const result = applyRemoteOps(db, order, options)
      applyRemoteOps(db, order, options) // repetir não muda nada
      const got = state(db)
      const { rejected, ...tables } = want
      if (rejected !== undefined) expect(result.rejected).toBe(rejected)
      for (const [table, rows] of Object.entries(tables)) expect(got[table as keyof typeof got]).toEqual(rows)
      db.close()
    }
  })
})
