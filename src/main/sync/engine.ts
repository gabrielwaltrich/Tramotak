import { SYNC_SEED_SQL } from '../db/syncTriggers'
import { getInternal, setInternal } from '../db/settings'
import { transaction, type Database } from '../db/database'
import { applyRemoteOps, retryDeferred, type RemoteOp } from './apply'
import { deviceId, markSent, pendingOps, persistSyncState } from './state'

/** Versão do protocolo que este app entende (docs/SYNC.md). Um outro dispositivo com versão maior é ignorado com aviso. */
export const SYNC_PROTOCOL = 1
const BATCH = 2000

export interface PeerFile {
  id: string
  name: string
}
export interface Peer {
  deviceId: string
  nickname: string
  protocol: number
  files: PeerFile[]
}

/** Onde as mudanças são trocadas (Google Drive; nos testes, uma pasta em memória). */
export interface SyncTransport {
  /** Os outros dispositivos e os arquivos de log de cada um (nunca o próprio). */
  peers(self: string): Promise<Peer[]>
  readLog(file: PeerFile): Promise<string>
  /** Grava um arquivo de log novo na pasta deste dispositivo. */
  writeLog(self: string, name: string, content: string): Promise<void>
  /** Garante a pasta e o `meta.json` deste dispositivo. */
  announce(self: string, meta: { protocol: number; nickname: string }): Promise<void>
}

export interface SyncSummary {
  pulled: number
  pushed: number
  deferred: number
  peers: number
  /** Dispositivos ignorados por serem de um protocolo mais novo. */
  tooNew: string[]
  at: number
}

/** Dados anteriores à sincronização entram no log uma vez (docs/SYNC.md §6). */
export function seedSyncLogOnce(db: Database): void {
  if (getInternal(db, 'sync.seeded') === true) return
  transaction(db, () => db.exec(SYNC_SEED_SQL))
  setInternal(db, 'sync.seeded', true)
}

const parseLog = (text: string): RemoteOp[] => {
  const ops: RemoteOp[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const o = JSON.parse(line) as Partial<RemoteOp>
      if (typeof o.e === 'string' && typeof o.k === 'string' && (o.op === 'put' || o.op === 'del') && typeof o.hlc === 'string') {
        ops.push({ e: o.e, k: o.k, op: o.op, hlc: o.hlc, d: o.d ?? null })
      }
    } catch {
      // linha ruim (arquivo cortado): as outras valem
    }
  }
  return ops
}

/** Uma rodada: lê o que os outros dispositivos fizeram, aplica, e envia o que este fez. */
export async function runSync(db: Database, transport: SyncTransport, options: { nickname: string; now?: () => number }): Promise<SyncSummary> {
  const self = deviceId(db) // grava o id do dispositivo antes de qualquer envio
  seedSyncLogOnce(db)
  await transport.announce(self, { protocol: SYNC_PROTOCOL, nickname: options.nickname })

  const summary: SyncSummary = { pulled: 0, pushed: 0, deferred: 0, peers: 0, tooNew: [], at: Math.floor((options.now?.() ?? Date.now()) / 1000) }

  const seen = db.prepare('SELECT 1 FROM sync_cursors WHERE device_id = ? AND file = ?')
  const markSeen = db.prepare('INSERT OR REPLACE INTO sync_cursors (device_id, file, position) VALUES (?, ?, 1)')
  const peers = await transport.peers(self)
  summary.peers = peers.length
  for (const peer of peers) {
    if (peer.protocol > SYNC_PROTOCOL) {
      summary.tooNew.push(peer.nickname || peer.deviceId.slice(0, 8))
      continue
    }
    db.prepare(
      `INSERT INTO sync_devices (device_id, nickname, protocol, last_seen) VALUES (?, ?, ?, ?)
       ON CONFLICT (device_id) DO UPDATE SET nickname = excluded.nickname, protocol = excluded.protocol, last_seen = excluded.last_seen`
    ).run(peer.deviceId, peer.nickname, peer.protocol, summary.at)
    // Arquivos já lidos nunca mudam (cada envio cria um novo): o cursor é só a lista dos nomes aplicados.
    for (const file of [...peer.files].sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.get(peer.deviceId, file.name)) continue
      const ops = parseLog(await transport.readLog(file))
      for (let i = 0; i < ops.length; i += BATCH) {
        const r = applyRemoteOps(db, ops.slice(i, i + BATCH))
        summary.pulled += r.applied
      }
      markSeen.run(peer.deviceId, file.name) // só depois de aplicar com sucesso
    }
  }
  retryDeferred(db)
  summary.deferred = (db.prepare('SELECT COUNT(*) AS n FROM sync_deferred').get() as { n: number }).n

  for (;;) {
    const ops = pendingOps(db, BATCH)
    if (ops.length === 0) break
    const name = `log-${ops[0].hlc}.jsonl`
    await transport.writeLog(self, name, ops.map((o) => JSON.stringify({ hlc: o.hlc, dev: self, e: o.e, k: o.k, op: o.op, d: o.d })).join('\n') + '\n')
    markSent(db, ops)
    summary.pushed += ops.length
  }
  persistSyncState(db)
  setInternal(db, 'sync.lastAt', summary.at)
  return summary
}
