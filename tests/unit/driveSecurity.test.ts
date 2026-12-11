import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const safe = vi.hoisted(() => ({
  isEncryptionAvailable: vi.fn(() => true),
  getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
  encryptString: (s: string) => Buffer.from(`enc:${s}`),
  decryptString: (b: Buffer) => b.toString().replace(/^enc:/, '')
}))
vi.mock('electron', () => ({ safeStorage: safe }))

import { openDatabase } from '../../src/main/db/database'
import { setInternal } from '../../src/main/db/settings'
import { createBackup } from '../../src/main/backup/backup'
import { getSecret, setSecret } from '../../src/main/secrets'
import { DriveBackup } from '../../src/main/drive/backup'
import type { DriveClient } from '../../src/main/drive/client'

beforeEach(() => {
  safe.isEncryptionAvailable.mockReturnValue(true)
  safe.getSelectedStorageBackend.mockReturnValue('gnome_libsecret')
})

describe('segredos', () => {
  it('recusa guardar quando o Linux só tem o backend basic_text', () => {
    const db = openDatabase(':memory:')
    safe.getSelectedStorageBackend.mockReturnValue('basic_text')
    expect(() => setSecret(db, 'google.refresh', 'token')).toThrow(/chaveiro/)
    safe.getSelectedStorageBackend.mockReturnValue('unknown')
    expect(() => setSecret(db, 'google.refresh', 'token')).toThrow(/chaveiro/)
  })

  it('com chaveiro de verdade guarda; apagar sempre funciona e quem já tem segredo continua lendo', () => {
    const db = openDatabase(':memory:')
    setSecret(db, 'k', 'valor')
    safe.getSelectedStorageBackend.mockReturnValue('basic_text')
    expect(getSecret(db, 'k')).toBe('valor')
    setSecret(db, 'k', null)
    expect(getSecret(db, 'k')).toBeNull()
  })
})

describe('backup enviado ao Drive', () => {
  const keys = (path: string) => {
    const copy = new DatabaseSync(path, { readOnly: true })
    try {
      return (copy.prepare('SELECT key FROM settings').all() as { key: string }[]).map((r) => r.key)
    } finally {
      copy.close()
    }
  }

  it('o arquivo não contém segredos nem a identidade de sincronização', async () => {
    const db = openDatabase(':memory:')
    setSecret(db, 'google.refresh', 'token')
    setSecret(db, 'google.clientSecret', 'segredo')
    setInternal(db, 'sync.deviceId', 'abc')
    setInternal(db, 'sync.hlc', 'x')
    setInternal(db, 'sync.folderId', 'pasta')
    setInternal(db, 'outra', 1)
    let sent: string[] = []
    const client = {
      ensureFolder: async () => 'pasta',
      uploadFile: async (_n: string, _p: string, path: string) => {
        sent = keys(path)
        return 'novo'
      },
      backups: async () => []
    } as unknown as DriveClient
    const backup = new DriveBackup({ db, client, tmpDir: mkdtempSync(join(tmpdir(), 'bk-')), connected: () => true })
    backup.setEnabled(true)
    expect((await backup.run()).error).toBeNull()
    expect(sent).toContain('internal.outra')
    expect(sent.filter((k) => /secret|sync\.(deviceId|hlc|folderId)/.test(k))).toEqual([])
  })

  it('backup local comum mantém a identidade de sincronização', () => {
    const db = openDatabase(':memory:')
    setInternal(db, 'sync.deviceId', 'abc')
    const { path } = createBackup(db, join(mkdtempSync(join(tmpdir(), 'bk-')), 'a.db'))
    expect(keys(path)).toContain('internal.sync.deviceId')
  })

  it('a poda usa a lixeira, ordena por modifiedAt e não roda se o backup novo está vazio', async () => {
    const db = openDatabase(':memory:')
    const mk = (newBytes: number) => {
      const trashed: string[] = []
      // nomes fora de ordem em relação à data de modificação
      const old = Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`, name: `Tramotak-auto-2020-01-0${8 - i}-0900.db`, bytes: 1, modifiedAt: 100 - i }))
      const client = {
        ensureFolder: async () => 'pasta',
        uploadFile: async () => 'novo',
        backups: async () => [...old, { id: 'novo', name: 'Tramotak-auto-2024-05-03-1030.db', bytes: newBytes, modifiedAt: 500 }],
        trash: async (id: string) => void trashed.push(id)
      } as unknown as DriveClient
      const b = new DriveBackup({ db, client, tmpDir: mkdtempSync(join(tmpdir(), 'bk-')), connected: () => true, now: () => new Date(2024, 4, 3, 10, 30) })
      b.setEnabled(true)
      return { b, trashed }
    }
    const ok = mk(10)
    await ok.b.run()
    expect(ok.trashed.sort()).toEqual(['o6', 'o7']) // os mais antigos por modifiedAt, não por nome
    const empty = mk(0)
    await empty.b.run()
    expect(empty.trashed).toEqual([])
  })

  it('downloads simultâneos de ids diferentes usam arquivos distintos', async () => {
    const db = openDatabase(':memory:')
    const client = {
      ensureFolder: async () => 'pasta',
      backups: async () => [{ id: 'idAAAAA', name: 'Tramotak-a.db', bytes: 1, modifiedAt: 1 }, { id: 'idBBBBB', name: 'Tramotak-b.db', bytes: 1, modifiedAt: 1 }],
      media: async (id: string) => new Response(id)
    } as unknown as DriveClient
    const b = new DriveBackup({ db, client, tmpDir: mkdtempSync(join(tmpdir(), 'bk-')), connected: () => true })
    const [x, y] = await Promise.all([b.download('idAAAAA'), b.download('idBBBBB')])
    expect(x).not.toBe(y)
  })
})
