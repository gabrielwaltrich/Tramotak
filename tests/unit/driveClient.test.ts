import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DriveClient } from '../../src/main/drive/client'
import type { DriveAuth } from '../../src/main/drive/auth'

const auth = { accessToken: vi.fn(async () => 'tok') } as unknown as DriveAuth
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

function make(replies: (Response | Error | ((init: RequestInit) => Promise<Response>))[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const sleeps: number[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = replies.shift()
    if (!next) throw new Error('fetch inesperado')
    if (next instanceof Error) throw next
    return typeof next === 'function' ? next(init) : next
  })
  const client = new DriveClient(auth, { sleep: async (ms) => void sleeps.push(ms), random: () => 1, timeoutMs: 50 })
  return { client, calls, sleeps }
}

afterEach(() => vi.unstubAllGlobals())

describe('DriveClient: retry, backoff e timeout', () => {
  it('429 → 429 → 200 termina em sucesso, com espera crescente', async () => {
    const { client, calls, sleeps } = make([json({}, 429), json({}, 429), json({ user: { emailAddress: 'a@b.c' } })])
    expect(await client.account()).toBe('a@b.c')
    expect(calls).toHaveLength(3)
    expect(sleeps).toEqual([1000, 2000])
  })

  it('respeita o Retry-After (em segundos)', async () => {
    const { client, sleeps } = make([json({}, 503, { 'Retry-After': '7' }), json({ user: {} })])
    await client.account()
    expect(sleeps).toEqual([7000])
  })

  it('403 de limite de taxa tenta de novo; 403 de permissão não', async () => {
    const rate = () => json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 403)
    const a = make([rate(), json({ user: {} })])
    await a.client.account()
    expect(a.calls).toHaveLength(2)
    const b = make([json({ error: { errors: [{ reason: 'forbidden' }] } }, 403)])
    await expect(b.client.account()).rejects.toThrow(/Sem permissão/)
    expect(b.calls).toHaveLength(1)
  })

  it('desiste depois de 5 tentativas e devolve o erro em português', async () => {
    const { client, calls } = make(Array.from({ length: 5 }, () => json({}, 500)))
    await expect(client.account()).rejects.toThrow(/Drive respondeu 500/)
    expect(calls).toHaveLength(5)
  })

  it('falha de rede é repetida; sem sucesso vira mensagem em português', async () => {
    const a = make([new TypeError('fetch failed'), json({ user: {} })])
    await a.client.account()
    expect(a.calls).toHaveLength(2)
    const b = make(Array.from({ length: 5 }, () => new TypeError('fetch failed')))
    await expect(b.client.account()).rejects.toThrow(/Sem conexão/)
  })

  it('requisição pendurada estoura o prazo em vez de ficar para sempre', async () => {
    const hang = (init: RequestInit) => new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    const { client, calls } = make(Array.from({ length: 5 }, () => hang))
    await expect(client.account()).rejects.toThrow(/não respondeu/)
    expect(calls).toHaveLength(5)
  })

  it('401 renova o token uma vez', async () => {
    const { client } = make([json({}, 401), json({ user: {} })])
    await client.account()
    expect(auth.accessToken).toHaveBeenLastCalledWith(true)
  })
})

describe('DriveClient: listagem, pastas e upload', () => {
  it('foldersNamed filtra pelo prefixo e segue a paginação', async () => {
    const folder = (id: string, name: string) => ({ id, name, mimeType: 'application/vnd.google-apps.folder' })
    const { client, calls } = make([
      json({ files: [folder('a1', 'Tramotak Sync · aaaa'), folder('x', 'Outra Tramotak Sync · b')], nextPageToken: 'p2' }),
      json({ files: [folder('b2', 'Tramotak Sync · bbbb')] })
    ])
    expect(await client.foldersNamed('Tramotak Sync · ')).toEqual([
      { id: 'a1', name: 'Tramotak Sync · aaaa' },
      { id: 'b2', name: 'Tramotak Sync · bbbb' }
    ])
    expect(calls[1].url).toContain('pageToken=p2')
  })

  it('ensureFolder reaproveita o id salvo; se foi pra lixeira, procura ou cria', async () => {
    const a = make([json({ id: 'f1', trashed: false })])
    expect(await a.client.ensureFolder('Pasta', 'f1')).toBe('f1')
    const b = make([json({ id: 'f1', trashed: true }), json({ files: [] }), json({ id: 'novo' })])
    expect(await b.client.ensureFolder('Pasta', 'f1')).toBe('novo')
    expect(b.calls[2].init.method).toBe('POST')
  })

  it('upload pequeno vai em multipart', async () => {
    const { client, calls } = make([json({ id: 'u1' })])
    expect(await client.upload('log.jsonl', 'pasta', new TextEncoder().encode('oi'))).toBe('u1')
    expect(calls[0].url).toContain('uploadType=multipart')
  })

  it('arquivo grande usa upload resumível em blocos, sem mandar o arquivo todo de uma vez', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'up-')), 'grande.db')
    const total = 6 * 1024 * 1024 // acima do limite do multipart
    writeFileSync(path, Buffer.alloc(total, 1))
    const chunk = 2 * 1024 * 1024
    const { client, calls } = make([
      new Response(null, { status: 200, headers: { Location: 'https://upload.example/session' } }),
      new Response(null, { status: 308, headers: { Range: `bytes=0-${chunk - 1}` } }),
      new Response(null, { status: 308, headers: { Range: `bytes=0-${2 * chunk - 1}` } }),
      json({ id: 'grande' })
    ])
    expect(await client.uploadFile('grande.db', 'pasta', path, chunk)).toBe('grande')
    expect(calls[0].url).toContain('uploadType=resumable')
    const puts = calls.slice(1)
    expect(puts.map((c) => (c.init.headers as Headers).get('Content-Range'))).toEqual([
      `bytes 0-${chunk - 1}/${total}`,
      `bytes ${chunk}-${2 * chunk - 1}/${total}`,
      `bytes ${2 * chunk}-${total - 1}/${total}`
    ])
    expect(Math.max(...puts.map((c) => (c.init.body as Buffer).length))).toBeLessThanOrEqual(chunk)
  })

  it('trash usa PATCH trashed:true (não DELETE)', async () => {
    const { client, calls } = make([json({})])
    await client.trash('abc12345')
    expect(calls[0].init.method).toBe('PATCH')
    expect(calls[0].init.body).toBe('{"trashed":true}')
  })
})
