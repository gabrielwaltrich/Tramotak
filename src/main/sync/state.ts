import { randomBytes } from 'node:crypto'
import { HlcClock, nodeOf } from '@shared/hlc'
import type { Database } from '../db/database'
import { getInternal, setInternal } from '../db/settings'

/**
 * Estado de sincronização de um banco: id do dispositivo, relógio lógico e a trava "aplicando mudanças de fora".
 * As funções SQL `sync_hlc()` e `sync_applying()` são usadas pelos gatilhos (db/syncTriggers.ts).
 */
interface SyncState {
  clock: HlcClock
  deviceId: string
  applying: number
}
const states = new WeakMap<Database, SyncState>()

/** Antes de existir o estado (banco recém-criado, ainda migrando), carimba com um relógio provisório. */
const fallbackClock = new HlcClock('0000')

/** Registra as funções SQL. Precisa rodar antes de qualquer escrita em tabela com gatilho de sync. */
export function installSyncFunctions(db: Database): void {
  db.function('sync_hlc', () => (states.get(db)?.clock ?? fallbackClock).tick())
  db.function('sync_applying', () => states.get(db)?.applying ?? 0)
}

/** Cria (uma vez) o id do dispositivo e carrega o relógio guardado. Depois das migrations. */
export function initSyncState(db: Database): SyncState {
  const existing = states.get(db)
  if (existing) return existing
  const stored = getInternal(db, 'sync.deviceId')
  let deviceId: string
  if (typeof stored === 'string' && /^[0-9a-f]{32}$/.test(stored)) {
    deviceId = stored
  } else {
    // Só em memória: gravar no banco ao abrir mexeria em bancos que nunca vão sincronizar. `persistSyncState` grava.
    deviceId = randomBytes(16).toString('hex')
  }
  const saved = getInternal(db, 'sync.hlc')
  const state: SyncState = { deviceId, clock: new HlcClock(nodeOf(deviceId), typeof saved === 'string' ? saved : null), applying: 0 }
  states.set(db, state)
  return state
}

/** Descarta o estado em memória (depois de mudar `sync.deviceId`/`sync.hlc` no banco): o próximo uso recarrega do banco. */
export function reloadSyncState(db: Database): void {
  states.delete(db)
  initSyncState(db)
}

/** Id do dispositivo, já gravado no banco (a sincronização só começa com ele guardado). */
export function deviceId(db: Database): string {
  persistSyncState(db)
  return initSyncState(db).deviceId
}
export const syncClock = (db: Database): HlcClock => initSyncState(db).clock

/** Guarda o id do dispositivo e o relógio (no fim de cada sincronização e ao fechar o app). */
export function persistSyncState(db: Database): void {
  const state = states.get(db)
  if (!state) return
  setInternal(db, 'sync.deviceId', state.deviceId)
  setInternal(db, 'sync.hlc', state.clock.current())
}

/** Executa `fn` sem registrar as escritas no log (usado ao aplicar mudanças vindas de outro dispositivo). */
export function withoutSyncLog<T>(db: Database, fn: () => T): T {
  const state = initSyncState(db)
  state.applying++
  try {
    return fn()
  } finally {
    state.applying--
  }
}

export interface SyncOp {
  seq: number
  e: string
  k: string
  op: 'put' | 'del'
  hlc: string
  d: unknown
}

/** Operações ainda não enviadas, da mais antiga à mais nova. */
export function pendingOps(db: Database, limit = 1000): SyncOp[] {
  const rows = db.prepare('SELECT seq, e, k, op, hlc, d FROM sync_log WHERE sent = 0 ORDER BY seq LIMIT ?').all(limit) as {
    seq: number
    e: string
    k: string
    op: 'put' | 'del'
    hlc: string
    d: string | null
  }[]
  return rows.map((r) => ({ ...r, d: r.d === null ? null : JSON.parse(r.d) }))
}

/** Marca como enviado. Se a linha mudou de novo durante o envio (outro `hlc`), a operação nova continua pendente. */
export function markSent(db: Database, ops: SyncOp[]): void {
  // Imutáveis (revisão, sessão) não precisam guardar o conteúdo depois de enviados: ele já está na tabela própria.
  const del = db.prepare(`UPDATE sync_log SET sent = 1, d = CASE WHEN e IN ('review', 'study_session') THEN NULL ELSE d END WHERE seq = ? AND hlc = ?`)
  for (const op of ops) del.run(op.seq, op.hlc)
}
