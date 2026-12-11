import { describe, expect, it } from 'vitest'
import { waitForCode } from '../../src/main/drive/auth'

const hit = async (base: string, query: string) => {
  const r = await fetch(`${base}/${query}`)
  return { status: r.status, text: await r.text() }
}

describe('servidor de loopback do login', () => {
  it('state errado responde 200 sem resolver o código; depois o certo resolve', async () => {
    const wait = waitForCode('estado-certo')
    const base = await wait.redirectUri
    let settled = false
    void wait.code.then(() => (settled = true), () => (settled = true))
    const bad = await hit(base, '?code=roubado&state=outro')
    expect(bad.status).toBe(200)
    expect(bad.text).toMatch(/inválido/)
    await new Promise((r) => setTimeout(r, 20))
    expect(settled).toBe(false)
    await hit(base, '?code=abc&state=estado-certo')
    expect(await wait.code).toBe('abc')
    wait.close()
  })

  it('access_denied vira mensagem em português', async () => {
    const wait = waitForCode('s')
    const base = await wait.redirectUri
    const rejected = expect(wait.code).rejects.toThrow(/não autorizou/)
    await hit(base, '?error=access_denied&state=s')
    await rejected
    wait.close()
  })

  it('caminho diferente de / devolve 404', async () => {
    const wait = waitForCode('s')
    const base = await wait.redirectUri
    expect((await fetch(`${base}/favicon.ico`)).status).toBe(404)
    wait.close()
    wait.code.catch(() => undefined)
  })
})
