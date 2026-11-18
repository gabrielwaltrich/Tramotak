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

const q = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

export class DriveClient {
  constructor(private readonly auth: DriveAuth) {}

  /** `fetch` com o token; tenta de novo uma vez se o Google disser que o token venceu. */
  async request(url: string, init: RequestInit = {}): Promise<Response> {
    const send = async (force: boolean) => {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${await this.auth.accessToken(force)}`)
      return fetch(url, { ...init, headers })
    }
    let response = await send(false)
    if (response.status === 401) response = await send(true)
    return response
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await this.request(url, init)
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
    })
    return created.id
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

  async remove(fileId: string): Promise<void> {
    const response = await this.request(`${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) throw await driveError(response)
  }
}
