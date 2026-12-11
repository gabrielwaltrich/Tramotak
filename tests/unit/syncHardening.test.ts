import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { deleteCourse, insertScannedCourse, revalidateCourse } from '../../src/main/db/courses'
import { answerCard } from '../../src/main/db/flashcards'
import { applyRemoteOps, retryDeferred, type RemoteOp } from '../../src/main/sync/apply'
import { COMPACT_AFTER_FILES, MAX_FILE_BYTES, runSync, type Peer, type PeerFile, type SyncTransport } from '../../src/main/sync/engine'
import { startNewSyncIdentity } from '../../src/main/sync/identity'
import { deviceId, pendingOps } from '../../src/main/sync/state'
import { discardWaiting, waitingByCourse } from '../../src/main/sync/controller'
import type { ScanResult } from '@shared/course'

/** Pasta de cada dispositivo como LISTA de arquivos (o Drive aceita nomes repetidos). */
class ListDrive {
  folders = new Map<string, { protocol: number; nickname: string; files: { id: string; name: string; content: string }[] }>()
  reads: string[] = []
  seq = 0
  failAfterWrite = false
  failRead: (f: PeerFile) => boolean = () => false
  withSizes = false
  for(): SyncTransport {
    return {
      announce: async (id, meta) => void (this.folders.get(id) ?? this.folders.set(id, { ...meta, files: [] }).get(id)),
      peers: async (me) =>
        [...this.folders]
          .filter(([id]) => id !== me)
          .map(([id, f]): Peer => ({ deviceId: id, nickname: f.nickname, protocol: f.protocol, files: f.files.map((x) => ({ id: x.id, name: x.name, size: this.withSizes ? x.content.length : undefined })) })),
      readLog: async (file) => {
        if (this.failRead(file)) throw new Error('403')
        this.reads.push(file.name)
        for (const f of this.folders.values()) for (const x of f.files) if (x.id === file.id) return x.content
        throw new Error('404')
      },
      writeLog: async (id, name, content) => {
        this.folders.get(id)!.files.push({ id: `f${++this.seq}`, name, content })
        if (this.failAfterWrite) {
          this.failAfterWrite = false
          throw new Error('resposta perdida')
        }
      },
      ownFiles: async (id) => this.folders.get(id)!.files.map((x) => ({ id: x.id, name: x.name })),
      deleteFile: async (id, file) => void (this.folders.get(id)!.files = this.folders.get(id)!.files.filter((x) => x.id !== file.id))
    }
  }
}

let a: Database
let b: Database
let drive: ListDrive
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2025-03-01T10:00:00Z'))
  a = openDatabase(':memory:')
  b = openDatabase(':memory:')
  drive = new ListDrive()
})
afterEach(() => {
  a.close()
  b.close()
  vi.useRealTimers()
})

const tick = (ms = 60_000) => vi.setSystemTime(Date.now() + ms)
const run = (db: Database, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args)
const all = (db: Database, sql: string) => db.prepare(sql).all() as Record<string, unknown>[]
const syncA = () => runSync(a, drive.for(), { nickname: 'PC' })
const syncB = () => runSync(b, drive.for(), { nickname: 'Celular' })

function course(db: Database) {
  run(db, "INSERT INTO courses (title, root_path, structure, numbering) VALUES ('C', 'gdrive:abc12', 'flat', 'dot')")
  run(db, "INSERT INTO lessons (course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (1, 'Aula', 'a.mp4', 'video', 0, 1, 1)")
}
const note = (db: Database, body: string) => run(db, 'INSERT INTO notes (lesson_id, body_md) VALUES (1, ?)', body)
const bodies = (db: Database) => all(db, 'SELECT body_md FROM notes ORDER BY body_md').map((r) => r.body_md)

describe('001 — reenvio depois de resposta perdida', () => {
  it('o outro dispositivo recebe as duas anotações mesmo com a pasta aceitando nomes repetidos', async () => {
    course(a)
    course(b)
    await syncA()
    note(a, 'n1')
    drive.failAfterWrite = true
    await expect(syncA()).rejects.toThrow('resposta perdida')
    tick()
    note(a, 'n2')
    await syncA()
    const names = drive.folders.get(deviceId(a))!.files.map((f) => f.name)
    expect(new Set(names).size).toBe(names.length) // nome único por envio
    await syncB()
    expect(bodies(b)).toEqual(['n1', 'n2'])
  })

  it('arquivos de mesmo nome (formato antigo) são lidos pelo id, nenhum é pulado', async () => {
    course(b)
    const id = 'a'.repeat(32)
    const line = (k: string, body: string) =>
      JSON.stringify({ hlc: '1740000000000-0000-aaaa', dev: id, e: 'note', k: k.repeat(32), op: 'put', d: { lesson: { c: 'gdrive:abc12', r: 'a.mp4' }, body, ts: null } }) + '\n'
    drive.folders.set(id, { protocol: 1, nickname: 'X', files: [{ id: 'x1', name: 'log-1.jsonl', content: line('1', 'um') }, { id: 'x2', name: 'log-1.jsonl', content: line('1', 'um') + line('2', 'dois') }] })
    await syncB()
    expect(bodies(b)).toEqual(['dois', 'um'])
  })

  it('propriedade: lotes com falhas aleatórias entre gravar e marcar terminam com A e B iguais', async () => {
    course(a)
    course(b)
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let i = 0; i < 40; i++) {
      tick()
      note(a, `a${i}`)
      if (rnd() < 0.4) drive.failAfterWrite = true
      await syncA().catch(() => undefined)
      if (rnd() < 0.5) await syncB()
    }
    await syncA()
    await syncB()
    expect(bodies(b)).toEqual(bodies(a))
    expect(bodies(b)).toHaveLength(40)
  })
})

describe('002 — sair da biblioteca não é apagar', () => {
  const lesson = (rel: string) => ({ title: rel, relPath: rel, kind: 'video' as const, size: 1, mtimeMs: 1, assets: [] })
  const scanOf = (rels: string[], warnings: ScanResult['warnings'] = []): ScanResult => ({
    structure: 'flat',
    lessons: rels.map(lesson),
    modules: [],
    warnings,
    stats: { modules: 0, lessons: rels.length, videos: rels.length, subtitles: 0, attachments: 0, totalBytes: 0 }
  })
  const importCourse = (db: Database, rels = ['a.mp4', 'b.mp4']) =>
    insertScannedCourse(db, { title: 'C', rootPath: 'gdrive:abc12', numbering: 'dot', scanStructure: 'flat' }, scanOf(rels))
  const dels = (db: Database) => all(db, "SELECT e, k FROM sync_log WHERE op = 'del'")

  it('excluir o curso não registra exclusão das anotações', () => {
    const id = importCourse(a)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (1, 'x')")
    deleteCourse(a, id)
    expect(dels(a)).toEqual([])
    expect(bodies(a)).toEqual([])
  })

  it('revalidar com pasta ilegível não toca em aulas nem notas', () => {
    const id = importCourse(a)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (1, 'x')")
    expect(() => revalidateCourse(a, id, scanOf(['a.mp4'], [{ code: 'unreadable', message: 'x', relPath: 'Mod' }]))).toThrow(/Nada foi alterado/)
    expect(all(a, 'SELECT COUNT(*) AS n FROM lessons')).toEqual([{ n: 2 }])
    expect(bodies(a)).toEqual(['x'])
    expect(dels(a)).toEqual([])
  })

  it('aula que some na revalidação completa não gera exclusão e volta com as anotações', () => {
    const id = importCourse(a)
    run(a, "INSERT INTO notes (lesson_id, body_md) VALUES (2, 'da b')")
    run(a, 'INSERT INTO lesson_progress (lesson_id, position_sec) VALUES (2, 77)')
    revalidateCourse(a, id, scanOf(['a.mp4']))
    expect(dels(a)).toEqual([])
    expect(bodies(a)).toEqual([])
    revalidateCourse(a, id, scanOf(['a.mp4', 'b.mp4']))
    retryDeferred(a)
    expect(bodies(a)).toEqual(['da b'])
    expect(all(a, 'SELECT position_sec FROM lesson_progress')).toEqual([{ position_sec: 77 }])
  })

  it('excluir e reimportar restaura anotações e progresso recebidos do outro dispositivo', async () => {
    importCourse(a)
    importCourse(b)
    note(b, 'do celular')
    run(b, 'INSERT INTO lesson_progress (lesson_id, position_sec) VALUES (1, 30)')
    await syncB()
    await syncA()
    expect(bodies(a)).toEqual(['do celular'])
    deleteCourse(a, 1)
    await syncA()
    expect(all(b, 'SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 1 }]) // o outro aparelho não perdeu nada
    importCourse(a)
    retryDeferred(a)
    expect(bodies(a)).toEqual(['do celular'])
    expect(all(a, 'SELECT position_sec FROM lesson_progress')).toEqual([{ position_sec: 30 }])
  })
})

describe('003 — carimbo no futuro', () => {
  it('é recusado e contado; a edição local posterior continua vencendo', () => {
    course(a)
    const key = '1'.repeat(32)
    const put = (hlc: string, body: string): RemoteOp => ({ e: 'note', k: key, op: 'put', hlc, d: { lesson: { c: 'gdrive:abc12', r: 'a.mp4' }, body, ts: null } })
    const future = `${Date.now() + 365 * 86400_000}`.padStart(13, '0') + '-0000-bbbb'
    const r = applyRemoteOps(a, [put(future, 'futuro'), put('lixo', 'malformado'), put('1740000000000-0000-bbbb', 'boa')])
    expect(r).toMatchObject({ applied: 1, rejected: 2 })
    tick()
    run(a, "UPDATE notes SET body_md = 'local', updated_at = updated_at + 1")
    const local = pendingOps(a).find((o) => o.e === 'note')!
    expect(local.hlc > '1740000000000-0000-bbbb').toBe(true)
    expect(local.hlc < future).toBe(true) // o relógio não saltou
    expect(bodies(a)).toEqual(['local'])
  })

  it('o motor avisa quando ignora operações', async () => {
    course(b)
    const id = 'b'.repeat(32)
    const future = `${Date.now() + 365 * 86400_000}-0000-bbbb`
    drive.folders.set(id, {
      protocol: 1,
      nickname: 'Relógio errado',
      files: [{ id: 'z', name: 'log-1.jsonl', content: JSON.stringify({ hlc: future, dev: id, e: 'note', k: '2'.repeat(32), op: 'put', d: { lesson: { c: 'gdrive:abc12', r: 'a.mp4' }, body: 'x' } }) + '\n' }]
    })
    const s = await syncB()
    expect(s.rejected).toBe(1)
    expect(s.warnings.join(' ')).toMatch(/ignoradas/)
    expect(bodies(b)).toEqual([])
  })
})

describe('004 — arquivo ilegível de um par', () => {
  it('não bloqueia o envio nem a leitura dos outros arquivos, e é tentado de novo', async () => {
    course(a)
    course(b)
    await syncA()
    note(a, 'bom')
    tick()
    await syncA()
    note(b, 'meu')
    const files = drive.folders.get(deviceId(a))!.files
    const ruim = files[files.length - 1]
    drive.failRead = (f) => f.id === ruim.id
    const s = await syncB()
    expect(s.failed.length).toBe(1)
    expect(s.warnings.join(' ')).toContain(ruim.name)
    expect(s.pushed).toBeGreaterThan(0) // o envio aconteceu
    drive.failRead = () => false
    await syncB()
    expect(bodies(b)).toEqual(['bom', 'meu'])
  })
})

describe('005 — carta importada recebe revisão remota', () => {
  it('o agendamento muda como no replay e os dois lados chegam ao mesmo estado', async () => {
    for (const db of [a, b]) void db
    run(a, "INSERT INTO decks (title) VALUES ('D')")
    run(a, "INSERT INTO cards (deck_id, front, back, state, interval_days, due, reps, lapses, stability, difficulty, last_review_at) VALUES (1, 'f', 'v', 'review', 30, 1745000000, 5, 0, 30, 5, 1740000000)")
    await syncA()
    await syncB() // B recebe a carta com o ponto de partida
    expect(all(b, 'SELECT state, reps, interval_days FROM cards')).toEqual([{ state: 'review', reps: 5, interval_days: 30 }])

    tick()
    const cardB = (all(b, 'SELECT id FROM cards')[0] as { id: number }).id
    answerCard(b, cardB, 1, 1000, Math.floor(Date.now() / 1000), () => 0.5) // errei no celular
    await syncB()
    await syncA()
    const cardA = all(a, 'SELECT state, reps, lapses, due FROM cards')[0]
    expect(cardA).toMatchObject({ reps: 6, lapses: 1 })
    expect(all(a, 'SELECT COUNT(*) AS n FROM reviews')).toEqual([{ n: 1 }])

    tick()
    const idA = (all(a, 'SELECT id FROM cards')[0] as { id: number }).id
    answerCard(a, idA, 3, 1000, Math.floor(Date.now() / 1000) + 5, () => 0.5)
    await syncA()
    await syncB()
    await syncA()
    expect(all(b, 'SELECT state, reps, lapses, due, interval_days FROM cards')).toEqual(all(a, 'SELECT state, reps, lapses, due, interval_days FROM cards'))
  })
})

describe('008 — compactação e limites', () => {
  it('200 rodadas deixam poucos arquivos e um dispositivo novo converge lendo só snapshot + logs recentes', async () => {
    course(a)
    course(b)
    run(a, "INSERT INTO decks (title) VALUES ('D')")
    run(a, "INSERT INTO cards (deck_id, front) VALUES (1, 'f')")
    note(a, 'inicial')
    for (let i = 0; i < 200; i++) {
      tick()
      run(a, 'INSERT OR IGNORE INTO lesson_progress (lesson_id, position_sec) VALUES (1, 0)')
      run(a, 'UPDATE lesson_progress SET position_sec = ?', i)
      if (i % 40 === 0) answerCard(a, 1, 3, 500, Math.floor(Date.now() / 1000))
      await syncA()
    }
    const files = drive.folders.get(deviceId(a))!.files
    expect(files.length).toBeLessThanOrEqual(COMPACT_AFTER_FILES + 1)
    expect(files.some((f) => f.name.startsWith('snapshot-'))).toBe(true)
    drive.reads = []
    await syncB()
    expect(drive.reads.length).toBeLessThanOrEqual(COMPACT_AFTER_FILES + 1)
    expect(all(b, 'SELECT position_sec FROM lesson_progress')).toEqual([{ position_sec: 199 }])
    expect(bodies(b)).toEqual(['inicial'])
    expect(all(b, 'SELECT COUNT(*) AS n FROM reviews')).toEqual([{ n: 5 }]) // vieram do snapshot, cujo conteúdo é reconstruído das tabelas
  })

  it('depois de enviada, a revisão não guarda o conteúdo no log', async () => {
    run(a, "INSERT INTO decks (title) VALUES ('D')")
    run(a, "INSERT INTO cards (deck_id, front) VALUES (1, 'f')")
    answerCard(a, 1, 3, 500)
    await syncA()
    expect(all(a, "SELECT d FROM sync_log WHERE e = 'review'")).toEqual([{ d: null }])
  })

  it('arquivo acima do limite é ignorado (sem baixar) e contado', async () => {
    course(b)
    const id = 'c'.repeat(32)
    drive.withSizes = true
    drive.folders.set(id, { protocol: 1, nickname: 'Gigante', files: [{ id: 'g', name: 'log-1.jsonl', content: 'x'.repeat(MAX_FILE_BYTES + 1) }] })
    const s = await syncB()
    expect(s.rejected).toBe(1)
    expect(drive.reads).toEqual([])
  })
})

describe('013 — restaurar backup', () => {
  it('o banco restaurado vira outro dispositivo e recebe as edições posteriores ao backup', async () => {
    course(a)
    note(a, 'antes')
    const antesId = (all(a, 'SELECT sync_id AS k FROM notes')[0] as { k: string }).k
    await syncA()
    const original = deviceId(a)
    // "backup": cópia do estado neste instante
    tick()
    note(a, 'depois do backup')
    await syncA()
    // restauração: banco B recebe o estado de antes (aqui, simulado copiando o log e a identidade)
    course(b)
    run(b, "INSERT INTO notes (lesson_id, body_md, sync_id) VALUES (1, 'antes', ?)", antesId)
    run(b, "INSERT INTO settings (key, value_json) VALUES ('internal.sync.deviceId', ?)", JSON.stringify(original))
    const fresh = startNewSyncIdentity(b)
    expect(fresh).not.toBe(original)
    expect(deviceId(b)).toBe(fresh)
    await syncB()
    expect(bodies(b)).toEqual(['antes', 'depois do backup'])
    expect(all(b, 'SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 2 }])
  })
})

describe('014 — pastas de terceiros', () => {
  it('operação que diz ser de outro dispositivo é descartada', async () => {
    course(b)
    const id = 'd'.repeat(32)
    const op = (dev: string, k: string) => JSON.stringify({ hlc: '1740000000000-0000-dddd', dev, e: 'note', k: k.repeat(32), op: 'put', d: { lesson: { c: 'gdrive:abc12', r: 'a.mp4' }, body: k } }) + '\n'
    drive.folders.set(id, { protocol: 1, nickname: 'Intruso', files: [{ id: 'i', name: 'log-1.jsonl', content: op(id, '1') + op('e'.repeat(32), '2') }] })
    const s = await syncB()
    expect(s.rejected).toBe(1)
    expect(bodies(b)).toEqual(['1'])
  })

  it('opções de baralho recebidas são normalizadas', () => {
    applyRemoteOps(a, [{ e: 'deck', k: '9'.repeat(32), op: 'put', hlc: '1740000000000-0000-aaaa', d: { title: 'D', options: '{"desiredRetention": 99, "evil": "<script>"}' } }])
    const json = (all(a, 'SELECT options_json AS o FROM decks')[0] as { o: string }).o
    expect(json).not.toContain('evil')
    expect(JSON.parse(json).desiredRetention).toBeLessThanOrEqual(0.97)
  })
})

describe('016 — operações adiadas órfãs', () => {
  const card = '1'.repeat(32)
  const rev = (hlc: string): RemoteOp => ({ e: 'review', k: '2'.repeat(32), op: 'put', hlc, d: { card, at: 1, rating: 3 } })
  it('exclusão da carta que chega depois limpa a revisão adiada', () => {
    expect(applyRemoteOps(a, [rev('1740000000001-0000-aaaa')]).deferred).toBe(1)
    applyRemoteOps(a, [{ e: 'card', k: card, op: 'del', hlc: '1740000000002-0000-aaaa', d: null }])
    expect(all(a, 'SELECT COUNT(*) AS n FROM sync_deferred')).toEqual([{ n: 0 }])
  })
  it('revisão que chega depois da exclusão da carta nem entra na fila', () => {
    applyRemoteOps(a, [{ e: 'card', k: card, op: 'del', hlc: '1740000000002-0000-aaaa', d: null }])
    applyRemoteOps(a, [rev('1740000000001-0000-aaaa')])
    expect(all(a, 'SELECT COUNT(*) AS n FROM sync_deferred')).toEqual([{ n: 0 }])
  })
  it('status agrupa por curso e dá para descartar', () => {
    const note = (k: string, c: string): RemoteOp => ({ e: 'note', k: k.repeat(32), op: 'put', hlc: '1740000000001-0000-aaaa', d: { lesson: { c, r: 'a.mp4' }, body: 'x' } })
    applyRemoteOps(a, [note('1', 'gdrive:x1'), note('2', 'gdrive:x1'), note('3', 'gdrive:y2'), rev('1740000000001-0000-aaaa')])
    expect(waitingByCourse(a)).toEqual([
      { course: 'gdrive:x1', count: 2 },
      { course: 'gdrive:y2', count: 1 },
      { course: null, count: 1 }
    ])
    expect(discardWaiting(a, 'gdrive:x1')).toBe(2)
    expect(waitingByCourse(a).map((g) => g.course)).toEqual(['gdrive:y2', null])
  })
})
