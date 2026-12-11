import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { answerCard } from '../../src/main/db/flashcards'
import { applyRemoteOps, retryDeferred, type RemoteOp } from '../../src/main/sync/apply'
import { markSent, pendingOps, type SyncOp } from '../../src/main/sync/state'

let a: Database
let b: Database
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2025-03-01T10:00:00Z'))
  a = openDatabase(':memory:')
  b = openDatabase(':memory:')
})
afterEach(() => {
  a.close()
  b.close()
  vi.useRealTimers()
})

const at = (iso: string) => vi.setSystemTime(new Date(iso))
const run = (db: Database, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args)
const all = (db: Database, sql: string) => db.prepare(sql).all() as Record<string, unknown>[]
const one = (db: Database, sql: string) => db.prepare(sql).get() as Record<string, unknown>

/** Mesmo curso do Drive e mesma aula nos dois lados (cada um tem o seu id inteiro). */
function seedCourse(db: Database, extraLessons = 0): number {
  for (let i = 0; i < extraLessons; i++) run(db, "INSERT INTO courses (title, root_path, structure, numbering) VALUES ('X', ?, 'flat', 'dot')", `gdrive:x${i}xxxxx`)
  run(db, "INSERT INTO courses (title, root_path, structure, numbering) VALUES ('C', 'gdrive:abc12', 'flat', 'dot')")
  const course = (one(db, "SELECT id FROM courses WHERE root_path = 'gdrive:abc12'") as { id: number }).id
  run(db, "INSERT INTO lessons (course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (?, 'Aula', 'Mod/a.mp4', 'video', 0, 1, 1)", course)
  return (one(db, 'SELECT id FROM lessons') as { id: number }).id
}

const toRemote = (o: SyncOp): RemoteOp => ({ e: o.e, k: o.k, op: o.op, hlc: o.hlc, d: o.d })

/** Envia o que `from` tem pendente para `to` e marca como enviado (uma "sincronização" de mão única). */
function ship(from: Database, to: Database) {
  const ops = pendingOps(from)
  const result = applyRemoteOps(to, ops.map(toRemote))
  markSent(from, ops)
  return result
}
const sync = (x: Database, y: Database) => {
  ship(x, y)
  ship(y, x)
}

describe('convergência entre dois dispositivos', () => {
  it('anotação criada, editada e apagada chega igual ao outro lado', () => {
    const la = seedCourse(a)
    seedCourse(b, 2) // ids inteiros diferentes de propósito
    run(a, "INSERT INTO notes (lesson_id, timestamp_sec, body_md) VALUES (?, 7.5, 'primeira')", la)
    ship(a, b)
    expect(all(b, 'SELECT body_md, timestamp_sec FROM notes')).toEqual([{ body_md: 'primeira', timestamp_sec: 7.5 }])

    at('2025-03-01T10:05:00Z')
    run(a, "UPDATE notes SET body_md = 'editada', updated_at = updated_at + 1")
    ship(a, b)
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'editada' }])
    expect(pendingOps(b)).toEqual([]) // aplicar não gera eco

    at('2025-03-01T10:06:00Z')
    run(a, 'DELETE FROM notes')
    ship(a, b)
    expect(all(b, 'SELECT * FROM notes')).toEqual([])
  })

  it('aplicar duas vezes a mesma coisa não duplica nem estraga', () => {
    const la = seedCourse(a)
    seedCourse(b)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (?, 'x')", la)
    const ops = pendingOps(a).map(toRemote)
    expect(applyRemoteOps(b, ops).applied).toBe(1)
    expect(applyRemoteOps(b, ops)).toMatchObject({ applied: 0, stale: 1 })
    expect(all(b, 'SELECT * FROM notes')).toHaveLength(1)
  })

  it('edição simultânea da mesma anotação: a mais recente vence nos dois lados', () => {
    const la = seedCourse(a)
    const lb = seedCourse(b)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (?, 'base')", la)
    sync(a, b)

    at('2025-03-01T11:00:00Z')
    run(a, "UPDATE notes SET body_md = 'do A', updated_at = updated_at + 1")
    at('2025-03-01T11:00:05Z')
    run(b, "UPDATE notes SET body_md = 'do B', updated_at = updated_at + 1")
    sync(a, b)
    sync(a, b)

    expect(all(a, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'do B' }])
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'do B' }])
    expect(lb).toBeGreaterThan(0)
  })

  it('relógio errado de um lado não faz o que veio depois perder', () => {
    const la = seedCourse(a)
    seedCourse(b)
    at('2025-03-01T16:00:00Z') // A com o relógio adiantado algumas horas
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (?, 'do A')", la)
    ship(a, b)
    at('2025-03-01T12:00:00Z') // B com a hora certa, mas já viu o carimbo de A
    run(b, "UPDATE notes SET body_md = 'depois, no B', updated_at = updated_at + 1")
    ship(b, a)
    expect(all(a, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'depois, no B' }])
  })

  it('progresso do vídeo vai e volta', () => {
    const la = seedCourse(a)
    seedCourse(b)
    run(a, 'INSERT INTO lesson_progress (lesson_id, position_sec, last_watched_at) VALUES (?, 95, 500)', la)
    ship(a, b)
    expect(all(b, 'SELECT position_sec, last_watched_at FROM lesson_progress')).toEqual([{ position_sec: 95, last_watched_at: 500 }])
    at('2025-03-01T10:30:00Z')
    run(b, 'UPDATE lesson_progress SET position_sec = 300, completed_at = 900')
    ship(b, a)
    expect(all(a, 'SELECT position_sec, completed_at FROM lesson_progress')).toEqual([{ position_sec: 300, completed_at: 900 }])
  })

  it('baralho, carta e revisões: o agendamento fica igual, mesmo com revisões nos dois lados', () => {
    run(a, "INSERT INTO decks (title) VALUES ('Biologia')")
    const deckA = (one(a, 'SELECT id FROM decks') as { id: number }).id
    run(a, "INSERT INTO cards (deck_id, front, back) VALUES (?, 'f', 'b')", deckA)
    sync(a, b)
    expect(all(b, 'SELECT title FROM decks')).toEqual([{ title: 'Biologia' }])
    const cardA = (one(a, 'SELECT id FROM cards') as { id: number }).id
    const cardB = (one(b, 'SELECT id FROM cards') as { id: number }).id

    // Cada lado estuda a carta sem ter visto o outro.
    const t1 = Math.floor(Date.parse('2025-03-02T09:00:00Z') / 1000)
    const t2 = t1 + 600
    answerCard(a, cardA, 3, 4000, t1)
    answerCard(b, cardB, 1, 6000, t2)
    sync(a, b)
    sync(a, b)

    const state = (db: Database) => one(db, 'SELECT state, step, interval_days, due, reps, lapses, last_review_at, stability, difficulty FROM cards')
    expect(state(a)).toEqual(state(b))
    expect(one(a, 'SELECT COUNT(*) AS n FROM reviews')).toEqual({ n: 2 })
    expect(one(b, 'SELECT COUNT(*) AS n FROM reviews')).toEqual({ n: 2 })
    expect(state(a).reps).toBe(2)
    // O tempo de estudo (sessões) também se soma nos dois.
    expect(one(a, 'SELECT SUM(seconds) AS s FROM study_sessions')).toEqual(one(b, 'SELECT SUM(seconds) AS s FROM study_sessions'))
  })

  it('apagar o baralho no A apaga as cartas no B', () => {
    run(a, "INSERT INTO decks (title) VALUES ('D')")
    run(a, "INSERT INTO cards (deck_id, front) VALUES (1, 'f')")
    sync(a, b)
    expect(all(b, 'SELECT * FROM cards')).toHaveLength(1)
    at('2025-03-01T10:10:00Z')
    run(a, 'DELETE FROM decks')
    sync(a, b)
    expect(all(b, 'SELECT * FROM cards')).toEqual([])
    expect(all(b, 'SELECT * FROM decks')).toEqual([])
  })

  it('anotação de um curso que ainda não existe aqui espera e entra depois que o curso é importado', () => {
    const la = seedCourse(a)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (?, 'esperando')", la)
    expect(ship(a, b)).toMatchObject({ applied: 0, deferred: 1 })
    expect(all(b, 'SELECT * FROM notes')).toEqual([])

    seedCourse(b) // o curso foi importado no B
    expect(retryDeferred(b)).toMatchObject({ applied: 1, deferred: 0 })
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'esperando' }])
    expect(pendingOps(b)).toEqual([])
  })

  it('operação de entidade desconhecida (protocolo mais novo) é ignorada sem quebrar', () => {
    expect(applyRemoteOps(b, [{ e: 'coisa_nova', k: 'x', op: 'put', hlc: '1740000000000-0000-aaaa', d: {} }])).toMatchObject({ applied: 0, stale: 1 })
  })
})
