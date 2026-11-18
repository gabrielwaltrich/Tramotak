import { mkdirSync, rmSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createWriteStream } from 'node:fs'
import { DRIVE_BACKUP_FOLDER_NAME, EMPTY_DRIVE_BACKUP_STATUS, type DriveBackupEntry, type DriveBackupStatus } from '@shared/drive'
import { FOLDER_AUTO_PREFIX, FOLDER_KEEP } from '@shared/backup'
import { AUTO_INTERVAL_SEC, createBackup, stamp } from '../backup/backup'
import type { Database } from '../db/database'
import { getInternal, setInternal } from '../db/settings'
import type { DriveClient } from './client'

const STATUS_KEY = 'driveBackup'
const FOLDER_KEY = 'driveBackupFolderId'
const AUTO_NAME = /^Tramotak-auto-\d{4}-\d{2}-\d{2}-\d{4}\.db$/

const totalChanges = (db: Database) => (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n

/**
 * Backup automático na pasta "Tramotak Backups" do Google Drive. O banco é copiado primeiro para a pasta do app
 * (consistente) e só então enviado; os 7 automáticos mais novos ficam, os outros vão para a lixeira do Drive.
 */
export class DriveBackup {
  private running: Promise<DriveBackupStatus> | null = null
  private baseline: number

  constructor(
    private readonly options: { db: Database; client: DriveClient; tmpDir: string; connected: () => boolean; now?: () => Date }
  ) {
    this.baseline = totalChanges(options.db)
  }

  private get now(): Date {
    return this.options.now?.() ?? new Date()
  }

  status(): DriveBackupStatus {
    const raw = getInternal(this.options.db, STATUS_KEY) as Partial<DriveBackupStatus> | undefined
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
    return raw && typeof raw === 'object'
      ? { enabled: raw.enabled === true, lastAt: num(raw.lastAt), lastFile: str(raw.lastFile), error: str(raw.error), errorAt: num(raw.errorAt), failingSince: num(raw.failingSince) }
      : { ...EMPTY_DRIVE_BACKUP_STATUS }
  }

  private save(status: DriveBackupStatus): DriveBackupStatus {
    setInternal(this.options.db, STATUS_KEY, status)
    return status
  }

  setEnabled(enabled: boolean): DriveBackupStatus {
    return this.save({ ...EMPTY_DRIVE_BACKUP_STATUS, enabled })
  }

  due(): boolean {
    const s = this.status()
    if (!s.enabled || !this.options.connected()) return false
    if (s.error !== null || s.lastAt === null) return true
    return Math.floor(this.now.getTime() / 1000) - s.lastAt >= AUTO_INTERVAL_SEC
  }

  changed(): boolean {
    return totalChanges(this.options.db) > this.baseline
  }

  run(): Promise<DriveBackupStatus> {
    this.running ??= this.write().finally(() => (this.running = null))
    return this.running
  }

  private async folderId(): Promise<string> {
    const saved = getInternal(this.options.db, FOLDER_KEY)
    const id = await this.options.client.ensureFolder(DRIVE_BACKUP_FOLDER_NAME, typeof saved === 'string' ? saved : null)
    if (id !== saved) setInternal(this.options.db, FOLDER_KEY, id)
    return id
  }

  private async write(): Promise<DriveBackupStatus> {
    const before = this.status()
    if (!before.enabled) return before
    const now = this.now
    const nowSec = Math.floor(now.getTime() / 1000)
    const file = `${FOLDER_AUTO_PREFIX}${stamp(now)}.db`
    const local = join(this.options.tmpDir, file)
    try {
      mkdirSync(this.options.tmpDir, { recursive: true })
      createBackup(this.options.db, local)
      const folder = await this.folderId()
      await this.options.client.upload(file, folder, await readFile(local))
      await this.prune(folder).catch((error) => console.error('Limpeza do backup no Drive falhou:', error))
      this.baseline = totalChanges(this.options.db)
      return this.save({ ...this.status(), enabled: true, lastAt: nowSec, lastFile: file, error: null, errorAt: null, failingSince: null })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return this.save({ ...this.status(), error: message, errorAt: nowSec, failingSince: before.failingSince ?? nowSec })
    } finally {
      rmSync(local, { force: true })
    }
  }

  private async prune(folder: string): Promise<void> {
    const autos = (await this.options.client.backups(folder)).filter((b) => AUTO_NAME.test(b.name)).sort((a, b) => b.name.localeCompare(a.name))
    for (const old of autos.slice(FOLDER_KEEP)) await this.options.client.remove(old.id)
  }

  async list(): Promise<DriveBackupEntry[]> {
    return this.options.client.backups(await this.folderId())
  }

  /** Baixa um backup do Drive para a pasta do app (para inspecionar e restaurar sem ler direto da nuvem). */
  async download(id: string): Promise<string> {
    if (!(await this.list()).some((b) => b.id === id)) throw new Error('Backup não encontrado no Drive')
    mkdirSync(this.options.tmpDir, { recursive: true })
    const dest = join(this.options.tmpDir, 'do-drive.db')
    const response = await this.options.client.media(id)
    await writeFile(dest, '')
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(dest))
    return dest
  }
}
