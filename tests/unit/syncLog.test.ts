import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { deviceId, initSyncState, markSent, pendingOps, withoutSyncLog } from '../../src/main/sync/state'

let db: Database
beforeEach(() => {
  db = openDatabase(':memory:')
})
afterEach(() => db.close())

const run = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args)
const ops = () => pendingOps(db)

function course(root: string): number {
  return Number(run("INSERT INTO courses (title, root_path, structure, numbering) VALUES ('C', ?, 'flat', 'dot')", root).lastInsertRowid)
}
function lesson(courseId: number, rel: string): number {
  return Number(run("INSERT INTO lessons (course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (?, 'A', ?, 'video', 0, 1, 1)", courseId, rel).lastInsertRowid)
}

describe('registro de mudanças para sincronizar', () => {
  it('cada dispositivo tem um id estável e as tabelas ganham sync_id', () => {
    const state = initSyncState(db)
    expect(state.deviceId).toMatch(/^[0-9a-f]{32}$/)
    expect(initSyncState(db).deviceId).toBe(state.deviceId)
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    run("INSERT INTO notes (lesson_id, body_md) VALUES (?, 'x')", lessonId)
    expect((db.prepare('SELECT sync_id FROM notes').get() as { sync_id: string }).sync_id).toMatch(/^[0-9a-f]{32}$/)
  })

  it('anotação de curso do Drive vira operação com a aula identificada por curso e caminho', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'Mod/a.mp4')
    run("INSERT INTO notes (lesson_id, timestamp_sec, body_md) VALUES (?, 12.5, 'olá')", lessonId)
    const [op] = ops()
    expect(op).toMatchObject({ e: 'note', op: 'put' })
    expect(op.d).toMatchObject({ lesson: { c: 'gdrive:abc12', r: 'Mod/a.mp4' }, ts: 12.5, body: 'olá' })
    expect(op.hlc).toMatch(/^\d{13}-[0-9a-f]{4}-[0-9a-f]{4}$/)
  })

  it('curso só local não sincroniza (o celular não tem os arquivos)', () => {
    const lessonId = lesson(course('/home/eu/curso'), 'a.mp4')
    run("INSERT INTO notes (lesson_id, body_md) VALUES (?, 'x')", lessonId)
    run('INSERT INTO lesson_progress (lesson_id, position_sec) VALUES (?, 30)', lessonId)
    expect(ops()).toEqual([])
  })

  it('editar troca a operação da mesma linha em vez de acumular; apagar vira exclusão com marca', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    run("INSERT INTO notes (lesson_id, body_md) VALUES (?, 'v1')", lessonId)
    run("UPDATE notes SET body_md = 'v2', updated_at = updated_at + 1")
    expect(ops()).toHaveLength(1)
    expect(ops()[0].d).toMatchObject({ body: 'v2' })

    const key = ops()[0].k
    run('DELETE FROM notes')
    expect(ops()).toHaveLength(1)
    expect(ops()[0]).toMatchObject({ op: 'del', k: key, d: null })
  })

  it('o progresso do vídeo guarda só a última posição', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    run('INSERT INTO lesson_progress (lesson_id, position_sec) VALUES (?, 5)', lessonId)
    for (const pos of [10, 20, 30]) run('UPDATE lesson_progress SET position_sec = ?, last_watched_at = ?', pos, 1000 + pos)
    expect(ops()).toHaveLength(1)
    expect(ops()[0]).toMatchObject({ e: 'lesson_progress', k: 'gdrive:abc12|a.mp4' })
    expect(ops()[0].d).toMatchObject({ pos: 30, last: 1030 })
  })

  it('baralho, carta e revisão: a carta aponta o baralho e a revisão aponta a carta; o agendamento não viaja', () => {
    run("INSERT INTO decks (title) VALUES ('D')")
    const deck = db.prepare('SELECT id, sync_id FROM decks').get() as { id: number; sync_id: string }
    run("INSERT INTO cards (deck_id, front, back) VALUES (?, 'f', 'b')", deck.id)
    const card = db.prepare('SELECT id, sync_id FROM cards').get() as { id: number; sync_id: string }
    run(
      "INSERT INTO reviews (card_id, reviewed_at, rating, state_before, interval_before, interval_after, ease_after) VALUES (?, 1000, 3, 'new', 0, 1, 2.5)",
      card.id
    )
    const byEntity = Object.fromEntries(ops().map((o) => [o.e, o]))
    expect(byEntity.deck.k).toBe(deck.sync_id)
    expect(byEntity.card.d).toMatchObject({ deck: deck.sync_id, front: 'f', back: 'b' })
    expect(byEntity.card.d).not.toHaveProperty('interval')
    expect(byEntity.review.d).toMatchObject({ card: card.sync_id, rating: 3, at: 1000 })

    // Estudar a carta muda o agendamento (due, interval…): não gera operação de carta nova.
    const before = byEntity.card.hlc
    run("UPDATE cards SET interval_days = 4, due = 99, state = 'review'")
    expect(ops().find((o) => o.e === 'card')!.hlc).toBe(before)

    // Apagar o baralho leva as cartas junto (cascata) e vira exclusão das duas.
    run('DELETE FROM decks')
    expect(ops().filter((o) => o.op === 'del').map((o) => o.e).sort()).toEqual(['card', 'deck'])
  })

  it('aplicar mudanças vindas de fora não gera eco', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    withoutSyncLog(db, () => {
      run("INSERT INTO notes (lesson_id, body_md, sync_id) VALUES (?, 'remota', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')", lessonId)
    })
    expect(ops()).toEqual([])
    run("UPDATE notes SET body_md = 'minha edição', updated_at = updated_at + 1")
    expect(ops()).toHaveLength(1)
  })

  it('o que já foi enviado sai do log', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    run("INSERT INTO notes (lesson_id, body_md) VALUES (?, 'x')", lessonId)
    markSent(db, ops())
    expect(ops()).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM sync_log').get()).toEqual({ n: 1 }) // a versão da linha continua guardada
  })
})

describe('envio e estado', () => {
  it('uma edição feita durante o envio não é descartada', () => {
    const lessonId = lesson(course('gdrive:abc12'), 'a.mp4')
    run("INSERT INTO notes (lesson_id, body_md) VALUES (?, 'v1')", lessonId)
    const sending = ops()
    run("UPDATE notes SET body_md = 'v2', updated_at = updated_at + 1")
    markSent(db, sending)
    expect(ops()).toHaveLength(1)
    expect(ops()[0].d).toMatchObject({ body: 'v2' })
  })

  it('abrir o banco não grava nada nas configurações; o id só é gravado ao sincronizar', () => {
    expect(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'internal.sync.%'").get()).toEqual({ n: 0 })
    const id = deviceId(db)
    expect(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'internal.sync.deviceId'").get()).toEqual({ n: 1 })
    expect(deviceId(db)).toBe(id)
  })
})
