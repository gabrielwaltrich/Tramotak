import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Database } from '../db/database'
import { getInternal, setInternal } from '../db/settings'
import { getSecret, hasSecret, setSecret } from '../secrets'
import type { DriveStatus } from '@shared/drive'

/**
 * Login no Google pelo fluxo de app instalado: o navegador abre a tela de consentimento e o Google devolve o código
 * para um servidor local temporário (127.0.0.1), com PKCE. Nada passa por servidor nosso: o Client ID é do projeto do
 * Google Cloud da própria pessoa e o token de acesso fica cifrado pelo cofre do sistema.
 *
 * Escopos: `drive.readonly` (navegar e tocar cursos) e `drive.file` (gravar os backups que o app mesmo cria).
 */
export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file']
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const LOGIN_TIMEOUT_MS = 3 * 60_000

const b64url = (buf: Buffer) => buf.toString('base64url')

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32))
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) }
}

export function buildAuthUrl(input: { clientId: string; redirectUri: string; challenge: string; state: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
    state: input.state,
    access_type: 'offline',
    prompt: 'consent'
  })
  return `${AUTH_URL}?${params}`
}

const PAGE = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><title>Tramotak</title><body style="font-family:system-ui;background:#171717;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h1>${title}</h1><p>${body}</p></div>`

/** Espera o redirecionamento do Google; devolve o `code` (ou lança com o motivo). */
export function waitForCode(state: string): { redirectUri: Promise<string>; code: Promise<string>; close: () => void } {
  let server: Server
  let resolveUri!: (uri: string) => void
  const redirectUri = new Promise<string>((r) => (resolveUri = r))
  const code = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('O login no Google demorou demais. Tente de novo.')), LOGIN_TIMEOUT_MS)
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/') {
        res.writeHead(404).end()
        return
      }
      const error = url.searchParams.get('error')
      const got = url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      if (url.searchParams.get('state') !== state || (!got && !error)) {
        res.end(PAGE('Pedido inválido', 'Volte ao Tramotak e tente conectar de novo.'))
        return
      }
      clearTimeout(timer)
      if (error || !got) {
        res.end(PAGE('Conexão cancelada', 'Você pode fechar esta aba e voltar ao Tramotak.'))
        reject(new Error(error === 'access_denied' ? 'Você não autorizou o acesso ao Drive.' : `O Google recusou o login (${error}).`))
        return
      }
      res.end(PAGE('Tramotak conectado ao Google Drive', 'Pode fechar esta aba e voltar ao Tramotak.'))
      resolve(got)
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolveUri(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))
  })
  return { redirectUri, code, close: () => server?.close() }
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

export class DriveAuth {
  private token: { value: string; expiresAt: number } | null = null
  private refreshing: Promise<string> | null = null

  constructor(
    private readonly db: Database,
    private readonly openExternal: (url: string) => Promise<void>
  ) {}

  status(): DriveStatus {
    const account = getInternal(this.db, 'google.account')
    return {
      configured: hasSecret(this.db, 'google.clientId') && hasSecret(this.db, 'google.clientSecret'),
      connected: hasSecret(this.db, 'google.refresh'),
      account: typeof account === 'string' ? account : null
    }
  }

  setCredentials(clientId: string, clientSecret: string): void {
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId.trim())) {
      throw new Error('O Client ID deve terminar com .apps.googleusercontent.com')
    }
    if (clientSecret.trim().length < 8) throw new Error('Informe o segredo do cliente (Client secret)')
    setSecret(this.db, 'google.clientId', clientId)
    setSecret(this.db, 'google.clientSecret', clientSecret)
    this.token = null
  }

  setAccount(email: string | null): void {
    setInternal(this.db, 'google.account', email)
  }

  private credentials(): { id: string; secret: string } {
    const id = getSecret(this.db, 'google.clientId')
    const secret = getSecret(this.db, 'google.clientSecret')
    if (!id || !secret) throw new Error('Informe o Client ID e o segredo do Google em Configurações → Google Drive.')
    return { id, secret }
  }

  private async tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body)
    })
    const data = (await response.json().catch(() => ({}))) as TokenResponse
    if (!response.ok) {
      const error = new Error(data.error_description || data.error || `Google respondeu ${response.status}`)
      ;(error as Error & { code?: string }).code = data.error
      throw error
    }
    return data
  }

  /** Abre o navegador, espera a autorização e guarda o token de renovação. */
  async connect(): Promise<DriveStatus> {
    const { id, secret } = this.credentials()
    const { verifier, challenge } = pkcePair()
    const state = b64url(randomBytes(16))
    const wait = waitForCode(state)
    try {
      const redirectUri = await wait.redirectUri
      await this.openExternal(buildAuthUrl({ clientId: id, redirectUri, challenge, state }))
      const code = await wait.code
      const data = await this.tokenRequest({
        client_id: id,
        client_secret: secret,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
      if (!data.access_token || !data.refresh_token) {
        throw new Error('O Google não devolveu a permissão de uso contínuo. Remova o acesso do Tramotak em myaccount.google.com/permissions e conecte de novo.')
      }
      setSecret(this.db, 'google.refresh', data.refresh_token)
      this.token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 }
    } finally {
      wait.close()
    }
    return this.status()
  }

  async disconnect(): Promise<void> {
    const refresh = getSecret(this.db, 'google.refresh')
    setSecret(this.db, 'google.refresh', null)
    this.setAccount(null)
    this.token = null
    if (refresh) await fetch(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refresh }) }).catch(() => undefined)
  }

  /** Token de acesso válido (renovado quando falta menos de 1 minuto). */
  accessToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.token && this.token.expiresAt - Date.now() > 60_000) return Promise.resolve(this.token.value)
    this.refreshing ??= this.refresh().finally(() => (this.refreshing = null))
    return this.refreshing
  }

  private async refresh(): Promise<string> {
    const refresh = getSecret(this.db, 'google.refresh')
    if (!refresh) throw new Error('Conecte ao Google Drive em Configurações → Google Drive.')
    const { id, secret } = this.credentials()
    try {
      const data = await this.tokenRequest({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' })
      if (!data.access_token) throw new Error('Resposta do Google sem token')
      this.token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 }
      return this.token.value
    } catch (error) {
      if ((error as { code?: string }).code === 'invalid_grant') {
        setSecret(this.db, 'google.refresh', null)
        this.token = null
        throw new Error('A conexão com o Google expirou. Conecte de novo em Configurações → Google Drive.', { cause: error })
      }
      throw error
    }
  }
}
