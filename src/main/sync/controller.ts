import { hostname } from 'node:os'
import type { SyncStatus } from '@shared/drive'
import type { Database } from '../db/database'
import { getInternal, setInternal } from '../db/settings'
import { runSync, type SyncSummary, type SyncTransport } from './engine'

const COURSE_OF = "COALESCE(json_extract(d, '$.lesson.c'), json_extract(d, '$.c'), json_extract(d, '$.course'))"

/** Operações adiadas agrupadas pelo curso de que dependem (docs/SYNC.md §6). */
export function waitingByCourse(db: Database): { course: string | null; count: number }[] {
  return (db.prepare(`SELECT ${COURSE_OF} AS course, COUNT(*) AS count FROM sync_deferred GROUP BY course ORDER BY (course IS NULL), course`).all() as unknown as { course: string | null; count: number }[])
}

export function discardWaiting(db: Database, course: string | null): number {
  const where = course === null ? `${COURSE_OF} IS NULL` : `${COURSE_OF} = ?`
  const { changes } = db.prepare(`DELETE FROM sync_deferred WHERE ${where}`).run(...(course === null ? [] : [course]))
  return Number(changes)
}

/** Estado e execução da sincronização (uma rodada de cada vez). */
export class SyncController {
  private running: Promise<SyncStatus> | null = null
  private tooNew: string[] = []

  constructor(
    private readonly db: Database,
    private readonly transport: () => SyncTransport,
    private readonly connected: () => boolean
  ) {}

  private get<T>(key: string, fallback: T): T {
    const v = getInternal(this.db, key)
    return v === undefined ? fallback : (v as T)
  }

  status(): SyncStatus {
    const count = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n
    const devices = this.db.prepare('SELECT device_id AS deviceId, nickname, last_seen AS lastSeen FROM sync_devices ORDER BY nickname').all() as unknown as SyncStatus['devices']
    return {
      enabled: this.get('sync.enabled', false),
      nickname: this.get('sync.nickname', hostname() || 'Computador'),
      lastAt: this.get<number | null>('sync.lastAt', null),
      error: this.get<string | null>('sync.error', null),
      pending: count('SELECT COUNT(*) AS n FROM sync_log WHERE sent = 0'),
      waiting: count('SELECT COUNT(*) AS n FROM sync_deferred'),
      waitingByCourse: waitingByCourse(this.db),
      warnings: this.get<string[]>('sync.warnings', []),
      devices,
      tooNew: this.tooNew
    }
  }

  setEnabled(enabled: boolean): void {
    setInternal(this.db, 'sync.enabled', enabled)
    if (!enabled) setInternal(this.db, 'sync.error', null)
  }

  setNickname(nickname: string): void {
    const clean = nickname.trim().slice(0, 40)
    if (!clean) throw new Error('Dê um nome para este dispositivo')
    setInternal(this.db, 'sync.nickname', clean)
  }

  /** Descarta o que espera por um curso que nunca será importado aqui (`null`: baralhos e cartas sem curso). */
  discardWaiting(course: string | null): number {
    return discardWaiting(this.db, course)
  }

  /** Há o que enviar (para sincronizar ao fechar o app). */
  hasPending(): boolean {
    return this.status().enabled && this.connected() && this.status().pending > 0
  }

  run(): Promise<SyncStatus> {
    this.running ??= this.round().finally(() => (this.running = null))
    return this.running
  }

  private async round(): Promise<SyncStatus> {
    if (!this.status().enabled) return this.status()
    try {
      if (!this.connected()) throw new Error('Conecte ao Google Drive para sincronizar.')
      const summary: SyncSummary = await runSync(this.db, this.transport(), { nickname: this.status().nickname })
      this.tooNew = summary.tooNew
      setInternal(this.db, 'sync.warnings', summary.warnings)
      setInternal(this.db, 'sync.error', null)
    } catch (error) {
      setInternal(this.db, 'sync.error', error instanceof Error ? error.message : String(error))
    }
    return this.status()
  }
}
