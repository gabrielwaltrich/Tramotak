/** Google Drive: conexão, backup na nuvem e cursos que moram no Drive. */

/** Prefixo de `courses.root_path` para um curso que mora numa pasta do Drive (`gdrive:<id da pasta>`). */
export const DRIVE_ROOT_PREFIX = 'gdrive:'
export const isDriveRoot = (rootPath: string): boolean => rootPath.startsWith(DRIVE_ROOT_PREFIX)
export const driveFolderId = (rootPath: string): string => rootPath.slice(DRIVE_ROOT_PREFIX.length)

/** Backups do Tramotak guardados no Drive: mesma regra da pasta (7 automáticos). */
export const DRIVE_BACKUP_FOLDER_NAME = 'Tramotak Backups'

export interface DriveStatus {
  /** Client ID e segredo já informados (projeto do Google Cloud da própria pessoa). */
  configured: boolean
  connected: boolean
  /** E-mail da conta conectada. */
  account: string | null
}

export interface DriveFolderEntry {
  id: string
  name: string
}

/** Onde navegar no seletor de pastas do Drive. */
export type DriveRoot = 'mine' | 'shared'

export interface DriveBackupStatus {
  /** Backup automático no Drive ligado. */
  enabled: boolean
  lastAt: number | null
  lastFile: string | null
  error: string | null
  errorAt: number | null
  failingSince: number | null
}

export const EMPTY_DRIVE_BACKUP_STATUS: DriveBackupStatus = {
  enabled: false,
  lastAt: null,
  lastFile: null,
  error: null,
  errorAt: null,
  failingSince: null
}

export interface DriveBackupEntry {
  id: string
  name: string
  bytes: number
  modifiedAt: number
}

// ── Sincronização com outros dispositivos (docs/SYNC.md) ────────────────────

export interface SyncDevice {
  deviceId: string
  nickname: string
  lastSeen: number | null
}

export interface SyncStatus {
  enabled: boolean
  /** Nome que os outros dispositivos veem para este. */
  nickname: string
  lastAt: number | null
  error: string | null
  /** Operações deste dispositivo ainda não enviadas. */
  pending: number
  /** Operações recebidas que esperam o curso ou o baralho existir aqui. */
  waiting: number
  /** O mesmo `waiting` por curso (`course: null` = baralhos/cartas); dá para descartar um curso que nunca será importado. */
  waitingByCourse: { course: string | null; count: number }[]
  /** Avisos da última rodada (arquivos ilegíveis, relógio errado em outro aparelho…); a sincronização não falhou por causa deles. */
  warnings: string[]
  devices: SyncDevice[]
  /** Dispositivos que usam um protocolo mais novo (precisa atualizar o app). */
  tooNew: string[]
}
