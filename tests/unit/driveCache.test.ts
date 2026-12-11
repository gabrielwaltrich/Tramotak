import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pruneDriveCache, remoteCachePath, setDriveCacheDir } from '../../src/main/drive/cache'
import { clearDriveCache, ensureLocal, setDriveClient, streamRemote } from '../../src/main/drive/files'
import type { DriveClient } from '../../src/main/drive/client'
import type { RemoteFile } from '../../src/main/db/remote'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drive-cache-'))
  setDriveCacheDir(dir)
})

const remote = (version: string, size = 6): RemoteFile => ({ courseId: 1, relPath: 'legenda.srt', fileId: 'file1', size, version })

describe('cache do Drive', () => {
  it('mesmo id e tamanho, versão diferente → baixa de novo e descarta a versão antiga', async () => {
    let n = 0
    setDriveClient({ media: async () => new Response(`conte${++n}`) } as unknown as DriveClient)
    const a = await ensureLocal(remote('v1'))
    expect(readFileSync(a, 'utf8')).toBe('conte1')
    expect(await ensureLocal(remote('v1'))).toBe(a) // mesma versão: reaproveita
    expect(n).toBe(1)
    const b = await ensureLocal(remote('v2'))
    expect(b).not.toBe(a)
    expect(readFileSync(b, 'utf8')).toBe('conte2')
    expect(existsSync(a)).toBe(false)
  })

  it('poda LRU: acima do limite remove as menos usadas e preserva as em uso', async () => {
    const mk = (name: string, ageSec: number) => {
      const p = join(dir, name)
      writeFileSync(p, 'x'.repeat(100))
      const t = new Date(Date.now() - ageSec * 1000)
      utimesSync(p, t, t)
      return p
    }
    const velho = mk('a.pdf', 300)
    const meio = mk('b.pdf', 200)
    const novo = mk('c.pdf', 100)
    const removed = await pruneDriveCache(new Set([velho]), 200)
    expect(removed).toBe(1)
    expect(existsSync(velho)).toBe(true) // em uso
    expect(existsSync(meio)).toBe(false)
    expect(existsSync(novo)).toBe(true)
  })

  it('limpar o cache espera o download em andamento terminar', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setDriveClient({ media: async () => (await gate, new Response('dados')) } as unknown as DriveClient)
    const pending = ensureLocal(remote('v1', 5))
    await new Promise((r) => setTimeout(r, 10))
    const cleared = clearDriveCache()
    release()
    await pending
    await cleared
    expect(existsSync(dir)).toBe(false)
  })

  it('o caminho inclui a versão e não deixa o id sair da pasta', () => {
    expect(remoteCachePath('../x', 'a.MP4', 'v1')).toMatch(/___x-[0-9a-f]{8}\.mp4$/)
    expect(remoteCachePath('id', 'a.mp4', 'v1')).not.toBe(remoteCachePath('id', 'a.mp4', 'v2'))
  })
})

describe('streamRemote com Range', () => {
  const file: RemoteFile = { courseId: 1, relPath: 'aula.mp4', fileId: 'vid1', size: 1000, version: 'v' }

  it('repassa o Range e devolve 206 com Content-Range', async () => {
    const media = vi.fn(async (_id: string, range?: string | null) => {
      expect(range).toBe('bytes=0-')
      return new Response('abc', { status: 206, headers: { 'Content-Length': '3', 'Content-Range': 'bytes 0-2/1000' } })
    })
    setDriveClient({ media } as unknown as DriveClient)
    const r = await streamRemote(file, 'bytes=0-')
    expect(r.status).toBe(206)
    expect(r.headers.get('Content-Range')).toBe('bytes 0-2/1000')
    expect(r.headers.get('Accept-Ranges')).toBe('bytes')
    expect(r.headers.get('Content-Type')).toBe('video/mp4')
  })

  it('sufixo (bytes=-500) é repassado como veio', async () => {
    const media = vi.fn(async () => new Response('x', { status: 206, headers: { 'Content-Range': 'bytes 500-999/1000' } }))
    setDriveClient({ media } as unknown as DriveClient)
    await streamRemote(file, 'bytes=-500')
    expect(media).toHaveBeenCalledWith('vid1', 'bytes=-500')
  })

  it('Range inválido: 416 do Drive chega ao player', async () => {
    setDriveClient({ media: async () => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */1000' } }) } as unknown as DriveClient)
    const r = await streamRemote(file, 'bytes=5000-')
    expect(r.status).toBe(416)
    expect(r.headers.get('Content-Range')).toBe('bytes */1000')
  })
})
