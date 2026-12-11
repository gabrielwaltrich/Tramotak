import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { runSync, SYNC_PROTOCOL, type Peer, type SyncTransport } from '../../src/main/sync/engine'
import { deviceId } from '../../src/main/sync/state'

/** "Drive" em memória: pasta por dispositivo com seus arquivos. */
class MemoryDrive {
  folders = new Map<string, { meta: { protocol: number; nickname: string }; files: Map<string, string> }>()
  reads = 0
  for(db: Database): SyncTransport {
    void db
    return {
      announce: async (id, meta) => void (this.folders.get(id) ?? this.folders.set(id, { meta, files: new Map() }).get(id)),
      peers: async (me) =>
        [...this.folders].filter(([id]) => id !== me).map(([id, f]): Peer => ({
          deviceId: id,
          nickname: f.meta.nickname,
          protocol: f.meta.protocol,
          files: [...f.files.keys()].map((name) => ({ id: `${id}/${name}`, name }))
        })),
      readLog: async (file) => {
        this.reads++
        const [id, name] = file.id.split('/')
        return this.folders.get(id)!.files.get(name)!
      },
      writeLog: async (id, name, content) => void this.folders.get(id)!.files.set(name, content)
    }
  }
}

let a: Database
let b: Database
let drive: MemoryDrive
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2025-03-01T10:00:00Z'))
  a = openDatabase(':memory:')
  b = openDatabase(':memory:')
  drive = new MemoryDrive()
})
afterEach(() => {
  a.close()
  b.close()
  vi.useRealTimers()
})

const run = (db: Database, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args)
const all = (db: Database, sql: string) => db.prepare(sql).all() as Record<string, unknown>[]
const syncA = () => runSync(a, drive.for(a), { nickname: 'PC' })
const syncB = () => runSync(b, drive.for(b), { nickname: 'Celular' })

function course(db: Database) {
  run(db, "INSERT INTO courses (title, root_path, structure, numbering) VALUES ('C', 'gdrive:abc12', 'flat', 'dot')")
  run(db, "INSERT INTO lessons (course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (1, 'Aula', 'a.mp4', 'video', 0, 1, 1)")
}

describe('rodada de sincronização', () => {
  it('dados que já existiam antes de ligar a sincronização chegam ao outro dispositivo, uma vez só', async () => {
    course(a)
    course(b)
    run(a, "INSERT INTO notes (lesson_id, body_md, updated_at) VALUES (1, 'antiga', 1000)")
    run(a, "INSERT INTO decks (title) VALUES ('D')")
    run(a, "INSERT INTO cards (deck_id, front) VALUES (1, 'f')")
    run(a, 'INSERT INTO lesson_progress (lesson_id, position_sec) VALUES (1, 42)')

    const first = await syncA()
    expect(first.pushed).toBe(4)
    expect((await syncB()).pulled).toBe(4)
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'antiga' }])
    expect(all(b, 'SELECT position_sec FROM lesson_progress')).toEqual([{ position_sec: 42 }])
    expect(all(b, 'SELECT front FROM cards')).toEqual([{ front: 'f' }])

    // Sem mudanças, nada é enviado nem relido.
    const reads = drive.reads
    expect((await syncA()).pushed).toBe(0)
    expect(await syncB()).toMatchObject({ pulled: 0, pushed: 0 })
    expect(drive.reads).toBe(reads)
  })

  it('o que um faz depois da primeira rodada chega ao outro, e o outro responde', async () => {
    course(a)
    course(b)
    await syncA()
    await syncB()

    vi.setSystemTime(new Date('2025-03-01T11:00:00Z'))
    run(a, "INSERT INTO notes (lesson_id, timestamp_sec, body_md) VALUES (1, 3, 'do PC')")
    await syncA()
    await syncB()
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'do PC' }])

    vi.setSystemTime(new Date('2025-03-01T11:30:00Z'))
    run(b, "UPDATE notes SET body_md = 'do celular', updated_at = updated_at + 1")
    await syncB()
    await syncA()
    expect(all(a, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'do celular' }])
  })

  it('dispositivo de protocolo mais novo é ignorado, com aviso', async () => {
    course(a)
    drive.folders.set('ffff0000ffff0000ffff0000ffff0000', { meta: { protocol: SYNC_PROTOCOL + 1, nickname: 'Futuro' }, files: new Map([['log-1.jsonl', 'x']]) })
    const summary = await syncA()
    expect(summary.tooNew).toEqual(['Futuro'])
    expect(drive.reads).toBe(0)
  })

  it('uma linha estragada no arquivo não derruba as outras', async () => {
    course(a)
    course(b)
    await syncA()
    drive.folders.get(deviceId(a))!.files.set(
      'log-9999999999999-0000-0000.jsonl',
      'isso não é json\n' + JSON.stringify({ hlc: '1740000000000-0000-aaaa', dev: deviceId(a), e: 'note', k: 'a'.repeat(32), op: 'put', d: { lesson: { c: 'gdrive:abc12', r: 'a.mp4' }, body: 'boa', ts: null } }) + '\n{"cortado'
    )
    expect((await syncB()).pulled).toBe(1)
    expect(all(b, 'SELECT body_md FROM notes')).toEqual([{ body_md: 'boa' }])
  })
})
