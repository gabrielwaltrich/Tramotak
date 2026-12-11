import { open, readFile, stat } from 'node:fs/promises'
import type { DriveBackupEntry, DriveFolderEntry, DriveRoot } from '@shared/drive'
import type { DriveAuth } from './auth'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
export const FOLDER_MIME = 'application/vnd.google-apps.folder'
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut'
const GOOGLE_APPS_PREFIX = 'application/vnd.google-apps.'
const FILE_FIELDS = 'id,name,mimeType,size,modifiedTime,md5Checksum,shortcutDetails(targetId,targetMimeType)'

export interface DriveFile {
  id: string
  name: string
  mimeType: string
  size: number
  /** md5 (arquivos binários) ou data de modificação: muda quando o conteúdo muda. */
  version: string
  modifiedMs: number
  isFolder: boolean
}

interface RawFile {
  id: string
  name: string
  mimeType: string
  size?: string
  modifiedTime?: string
  md5Checksum?: string
  shortcutDetails?: { targetId: string; targetMimeType: string }
}

/** Erros da API do Drive em português. */
export async function driveError(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null
  const reason = body?.error?.errors?.[0]?.reason ?? ''
  if (response.status === 401) return new Error('A conexão com o Google expirou. Conecte de novo em Configurações → Google Drive.')
  if (response.status === 404) return new Error('Arquivo ou pasta não encontrado no Drive (apagado ou sem acesso).')
  if (reason === 'downloadQuotaExceeded') return new Error('O Google bloqueou temporariamente o download deste arquivo (cota excedida). Tente mais tarde.')
  if (response.status === 403 && /rateLimit|userRateLimit/i.test(reason)) return new Error('O Google pediu para esperar um pouco (muitas requisições). Tente de novo em instantes.')
  if (response.status === 403 && reason === 'storageQuotaExceeded') return new Error('O seu Drive está sem espaço livre.')
  if (response.status === 403) return new Error('Sem permissão no Drive para esta operação.')
  return new Error(body?.error?.message ?? `O Drive respondeu ${response.status}`)
}

function toFile(raw: RawFile): DriveFile {
  const modifiedMs = raw.modifiedTime ? Date.parse(raw.modifiedTime) : 0
  return {
    id: raw.id,
    name: raw.name,
    mimeType: raw.mimeType,
    size: raw.size ? Number(raw.size) : 0,
    version: raw.md5Checksum ?? raw.modifiedTime ?? '',
    modifiedMs: Number.isFinite(modifiedMs) ? modifiedMs : 0,
    isFolder: raw.mimeType === FOLDER_MIME
  }
}

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_ATTEMPTS = 5
const UPLOAD_TIMEOUT_MS = 120_000
const MULTIPART_LIMIT = 5 * 1024 * 1024
const UPLOAD_CHUNK = 8 * 1024 * 1024
const BASE_DELAY_MS = 1000
const MAX_DELAY_MS = 60_000
/** Corpos em stream não podem ser reenviados: nesse caso não há nova tentativa. */
const isStream = (body: unknown): boolean => typeof ReadableStream !== 'undefined' && body instanceof ReadableStream

export interface RequestOptions {
  /** Prazo de cada tentativa (padrão 30 s). */
  timeoutMs?: number
  /** `false` = uma única tentativa. */
  retry?: boolean
}

/** Ajustes injetáveis (testes). */
export interface ClientTuning {
  timeoutMs?: number
  maxAttempts?: number
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}

function isTransient(error: unknown): boolean {
  const name = (error as { name?: string })?.name
  return name === 'TimeoutError' || name === 'AbortError' || error instanceof TypeError
}

function networkError(error: unknown, timeoutMs: number): Error {
  const name = (error as { name?: string })?.name
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new Error(`O Google Drive não respondeu em ${Math.round(timeoutMs / 1000)} s. Verifique a conexão e tente de novo.`, { cause: error })
  }
  if (error instanceof TypeError) return new Error('Sem conexão com o Google Drive. Verifique a internet e tente de novo.', { cause: error })
  return error instanceof Error ? error : new Error(String(error))
}

async function shouldRetry(response: Response): Promise<boolean> {
  if (response.status === 429 || (response.status >= 500 && response.status <= 504)) return true
  if (response.status !== 403) return false
  const body = (await response.clone().json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null
  return /rateLimit|userRateLimit/i.test(body?.error?.errors?.[0]?.reason ?? '')
}

/** Espera exponencial com jitter; `Retry-After` (segundos ou data) manda quando existe. */
function backoffMs(attempt: number, retryAfter: string | null, random: () => number): number {
  if (retryAfter) {
    const seconds = Number(retryAfter)
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now()
    if (Number.isFinite(ms)) return Math.min(Math.max(ms, 0), MAX_DELAY_MS)
  }
  return Math.min(BASE_DELAY_MS * 2 ** (attempt - 1) * (0.5 + random() / 2), MAX_DELAY_MS)
}

const q = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

export class DriveClient {
  constructor(
    private readonly auth: DriveAuth,
    private readonly tuning: ClientTuning = {}
  ) {}

  /**
   * `fetch` com o token. Tenta de novo uma vez se o Google disser que o token venceu e, com espera exponencial
   * (e `Retry-After`), em 429, 5xx, 403 de limite de taxa e falhas de rede/timeout. Cada tentativa tem prazo.
   */
  async request(url: string, init: RequestInit = {}, options: RequestOptions = {}): Promise<Response> {
    const timeoutMs = options.timeoutMs ?? this.tuning.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const maxAttempts = options.retry === false || isStream(init.body) ? 1 : (this.tuning.maxAttempts ?? MAX_ATTEMPTS)
    const sleep = this.tuning.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const random = this.tuning.random ?? Math.random
    const send = async (force: boolean) => {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${await this.auth.accessToken(force)}`)
      // O prazo vale até os cabeçalhos chegarem; depois, o corpo (vídeo, backup) pode demorar o quanto precisar.
      const timeout = new AbortController()
      const timer = setTimeout(() => timeout.abort(new DOMException('Tempo esgotado', 'TimeoutError')), timeoutMs)
      const signal = init.signal ? AbortSignal.any([init.signal, timeout.signal]) : timeout.signal
      try {
        return await fetch(url, { ...init, headers, signal })
      } finally {
        clearTimeout(timer)
      }
    }
    let refreshed = false
    for (let attempt = 1; ; attempt++) {
      let response: Response
      try {
        response = await send(false)
        if (response.status === 401 && !refreshed) {
          refreshed = true
          response = await send(true)
        }
      } catch (error) {
        if (init.signal?.aborted) throw error
        if (attempt >= maxAttempts || !isTransient(error)) throw networkError(error, timeoutMs)
        await sleep(backoffMs(attempt, null, random))
        continue
      }
      if (attempt >= maxAttempts || !(await shouldRetry(response))) return response
      const wait = backoffMs(attempt, response.headers.get('Retry-After'), random)
      await response.body?.cancel().catch(() => undefined)
      await sleep(wait)
    }
  }

  private async json<T>(url: string, init?: RequestInit, options?: RequestOptions): Promise<T> {
    const response = await this.request(url, init, options)
    if (!response.ok) throw await driveError(response)
    return (await response.json()) as T
  }

  async account(): Promise<string> {
    const data = await this.json<{ user?: { emailAddress?: string; displayName?: string } }>(`${API}/about?fields=user(emailAddress,displayName)`)
    return data.user?.emailAddress ?? data.user?.displayName ?? 'conta do Google'
  }

  /** Todos os filhos de uma pasta (ou resultado de uma busca), seguindo a paginação. Atalhos viram o alvo deles. */
  private async list(query: string, fields = FILE_FIELDS): Promise<DriveFile[]> {
    const out: DriveFile[] = []
    let pageToken = ''
    do {
      const params = new URLSearchParams({
        q: query,
        fields: `nextPageToken,files(${fields})`,
        pageSize: '1000',
        orderBy: 'name',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      })
      if (pageToken) params.set('pageToken', pageToken)
      const data = await this.json<{ files?: RawFile[]; nextPageToken?: string }>(`${API}/files?${params}`)
      for (const raw of data.files ?? []) {
        if (raw.mimeType === SHORTCUT_MIME && raw.shortcutDetails) {
          // O atalho aponta para outro arquivo/pasta: usa o id do alvo, mantendo o nome do atalho.
          out.push({ ...toFile({ ...raw, id: raw.shortcutDetails.targetId, mimeType: raw.shortcutDetails.targetMimeType }), name: raw.name })
        } else if (!raw.mimeType.startsWith(GOOGLE_APPS_PREFIX) || raw.mimeType === FOLDER_MIME) {
          out.push(toFile(raw))
        }
        // Documentos, planilhas e apresentações do Google não são arquivos baixáveis: ficam de fora.
      }
      pageToken = data.nextPageToken ?? ''
    } while (pageToken)
    return out
  }

  children(folderId: string): Promise<DriveFile[]> {
    return this.list(`${q(folderId)} in parents and trashed = false`)
  }

  /** Pastas para o seletor: "Meu Drive" (raiz) ou "Compartilhados comigo" (só na raiz). */
  async folders(parent: string | null, root: DriveRoot): Promise<DriveFolderEntry[]> {
    const query =
      parent !== null ? `${q(parent)} in parents and mimeType = '${FOLDER_MIME}' and trashed = false`
      : root === 'shared' ? `sharedWithMe = true and mimeType = '${FOLDER_MIME}' and trashed = false`
      : `'root' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`
    return (await this.list(query, 'id,name,mimeType')).map((f) => ({ id: f.id, name: f.name }))
  }

  async folderName(id: string): Promise<string> {
    const raw = await this.json<RawFile>(`${API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType&supportsAllDrives=true`)
    if (raw.mimeType !== FOLDER_MIME) throw new Error('Isto não é uma pasta do Drive.')
    return raw.name
  }

  /** Conteúdo (ou um trecho, com `range`) de um arquivo. A resposta ainda não foi lida: quem chama consome o corpo. */
  async media(fileId: string, range?: string | null): Promise<Response> {
    const headers: Record<string, string> = {}
    if (range) headers.Range = range
    const response = await this.request(`${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, { headers })
    if (!response.ok && response.status !== 416) throw await driveError(response)
    return response
  }

  // ── Backup (arquivos criados pelo próprio app) ───────────────────────────

  async ensureFolder(name: string, existingId: string | null): Promise<string> {
    if (existingId) {
      const response = await this.request(`${API}/files/${encodeURIComponent(existingId)}?fields=id,trashed`)
      if (response.ok && !((await response.json()) as { trashed?: boolean }).trashed) return existingId
    }
    const found = await this.list(`name = ${q(name)} and mimeType = '${FOLDER_MIME}' and trashed = false and 'root' in parents`, 'id,name,mimeType')
    if (found[0]) return found[0].id
    const created = await this.json<{ id: string }>(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME })
    })
    return created.id
  }

  async upload(name: string, parentId: string, data: Uint8Array): Promise<string> {
    const boundary = `tramotak${Date.now().toString(36)}`
    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parentId] })}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`
    )
    const body = Buffer.concat([head, Buffer.from(data), Buffer.from(`\r\n--${boundary}--`)])
    const created = await this.json<{ id: string }>(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body
    }, { timeoutMs: UPLOAD_TIMEOUT_MS })
    return created.id
  }

  /**
   * Envia um arquivo do disco. Pequenos vão num pedido só; grandes usam upload resumível, lido e enviado em blocos
   * (memória limitada ao tamanho do bloco) e cada bloco tem as suas tentativas.
   */
  async uploadFile(name: string, parentId: string, path: string, chunkSize = UPLOAD_CHUNK): Promise<string> {
    const total = (await stat(path)).size
    if (total < MULTIPART_LIMIT) return this.upload(name, parentId, await readFile(path))
    const step = Math.max(256 * 1024, Math.floor(chunkSize / (256 * 1024)) * 256 * 1024)
    const start = await this.request(
      `${UPLOAD}/files?uploadType=resumable&fields=id`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(total) },
        body: JSON.stringify({ name, parents: [parentId] })
      },
      { timeoutMs: UPLOAD_TIMEOUT_MS }
    )
    if (!start.ok) throw await driveError(start)
    const session = start.headers.get('Location')
    if (!session) throw new Error('O Drive não iniciou o envio do arquivo.')
    const handle = await open(path, 'r')
    try {
      let offset = 0
      for (;;) {
        const size = Math.min(step, total - offset)
        const chunk = Buffer.alloc(size)
        const { bytesRead } = await handle.read(chunk, 0, size, offset)
        if (bytesRead !== size) throw new Error('O arquivo de backup mudou durante o envio.')
        const response = await this.request(
          session,
          { method: 'PUT', headers: { 'Content-Range': `bytes ${offset}-${offset + size - 1}/${total}` }, body: chunk },
          { timeoutMs: UPLOAD_TIMEOUT_MS }
        )
        if (response.status === 308) {
          const range = /bytes=0-(\d+)/.exec(response.headers.get('Range') ?? '')
          offset = range ? Number(range[1]) + 1 : offset + size
          continue
        }
        if (!response.ok) throw await driveError(response)
        return ((await response.json()) as { id: string }).id
      }
    } finally {
      await handle.close()
    }
  }

  async backups(folderId: string): Promise<DriveBackupEntry[]> {
    const files = await this.list(`${q(folderId)} in parents and trashed = false and name contains 'Tramotak-'`)
    return files
      .filter((f) => !f.isFolder && /^Tramotak-.+\.db$/.test(f.name))
      .map((f) => ({ id: f.id, name: f.name, bytes: f.size, modifiedAt: Math.floor(f.modifiedMs / 1000) }))
      .sort((a, b) => b.modifiedAt - a.modifiedAt || b.name.localeCompare(a.name))
  }

  // ── Sincronização com outros dispositivos ────────────────────────────────

  /** Pastas cujo nome começa com `prefix` (as de todos os dispositivos, que o `drive.readonly` enxerga). */
  async foldersNamed(prefix: string): Promise<DriveFolderEntry[]> {
    const found = await this.list(`name contains ${q(prefix)} and mimeType = '${FOLDER_MIME}' and trashed = false`, 'id,name,mimeType')
    return found.filter((f) => f.name.startsWith(prefix)).map((f) => ({ id: f.id, name: f.name }))
  }

  async files(folderId: string): Promise<{ id: string; name: string; size: number }[]> {
    return (await this.children(folderId)).filter((f) => !f.isFolder).map((f) => ({ id: f.id, name: f.name, size: f.size }))
  }

  async readText(fileId: string): Promise<string> {
    return (await this.media(fileId)).text()
  }

  /** Manda para a lixeira do Drive (recuperável); só precisa do escopo `drive.file` para arquivos criados pelo app. */
  async trash(fileId: string): Promise<void> {
    const response = await this.request(`${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    })
    if (!response.ok && response.status !== 404) throw await driveError(response)
  }

  /** Apaga em definitivo (sem lixeira). */
  async remove(fileId: string): Promise<void> {
    const response = await this.request(`${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) throw await driveError(response)
  }
}
