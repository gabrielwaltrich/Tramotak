import { randomBytes } from 'node:crypto'
import { REVIEW_DATA, REVIEW_FROM, SESSION_DATA, SYNC_SEED_SQL } from '../db/syncTriggers'
import { getInternal, setInternal } from '../db/settings'
import { transaction, type Database } from '../db/database'
import { applyRemoteOps, retryDeferred, type RemoteOp } from './apply'
import { captureSchedBases } from './schedule'
import { deviceId, markSent, pendingOps, persistSyncState, syncClock } from './state'

/** Versão do protocolo que este app entende (docs/SYNC.md). Um outro dispositivo com versão maior é ignorado com aviso. */
export const SYNC_PROTOCOL = 1
const BATCH = 2000

/** Limites de leitura (docs/SYNC.md §7): um arquivo de outro dispositivo nunca é confiável. */
export const MAX_FILE_BYTES = 32 * 1024 * 1024
export const MAX_ROUND_BYTES = 256 * 1024 * 1024
export const MAX_FILE_OPS = 250_000
/** Passando disso, o dono da pasta compacta os `log-*` num `snapshot-*` (docs/SYNC.md §4). */
export const COMPACT_AFTER_FILES = 50
const READ_CONCURRENCY = 4

export interface PeerFile {
  id: string
  name: string
  /** Tamanho em bytes, quando o transporte sabe (evita baixar o que passa do limite). */
  size?: number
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
  /** Grava um arquivo novo (sempre novo, nunca sobrescreve) na pasta deste dispositivo. */
  writeLog(self: string, name: string, content: string): Promise<void>
  /** Garante a pasta e o `meta.json` deste dispositivo. */
  announce(self: string, meta: { protocol: number; nickname: string }): Promise<void>
  /** Arquivos que este dispositivo já enviou (para compactar). Sem isso, não há compactação. */
  ownFiles?(self: string): Promise<PeerFile[]>
  deleteFile?(self: string, file: PeerFile): Promise<void>
}

export interface SyncSummary {
  pulled: number
  pushed: number
  deferred: number
  peers: number
  /** Dispositivos ignorados por serem de um protocolo mais novo. */
  tooNew: string[]
  /** Operações recusadas por carimbo no futuro/malformado ou que dizem ser de outro dispositivo. */
  rejected: number
  /** Arquivos que não puderam ser lidos ou aplicados (tentados de novo na próxima rodada). */
  failed: string[]
  /** Avisos para mostrar ao usuário (a rodada não falhou por causa deles). */
  warnings: string[]
  /** Este dispositivo compactou os próprios logs nesta rodada. */
  compacted: boolean
  at: number
}

/** Dados anteriores à sincronização entram no log uma vez (docs/SYNC.md §6). */
export function seedSyncLogOnce(db: Database): void {
  if (getInternal(db, 'sync.seeded') === true) return
  transaction(db, () => db.exec(SYNC_SEED_SQL))
  setInternal(db, 'sync.seeded', true)
}

const kindOf = (name: string): 'log' | 'snapshot' | null => (/^log-.+\.jsonl$/.test(name) ? 'log' : /^snapshot-.+\.jsonl$/.test(name) ? 'snapshot' : null)
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

interface ParsedFile {
  ops: RemoteOp[]
  /** Linhas descartadas: de outro dispositivo (`dev` ≠ dono da pasta) ou acima do limite de operações. */
  rejected: number
  /** Só em snapshots: nomes dos logs que ele substitui. */
  covers: string[]
}

/**
 * Lê um arquivo de log ou snapshot. `owner` é o dispositivo dono da pasta (`meta.device`): linha que diga ser de outro
 * é descartada (uma pasta alheia não fala em nome de ninguém).
 */
export function parseLogFile(text: string, owner: string): ParsedFile {
  const parsed: ParsedFile = { ops: [], rejected: 0, covers: [] }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const o = JSON.parse(line) as Partial<RemoteOp> & { dev?: unknown; snapshot?: unknown; covers?: unknown }
      if (o.snapshot !== undefined) {
        if (Array.isArray(o.covers)) parsed.covers = o.covers.filter((c): c is string => typeof c === 'string')
        continue
      }
      if (typeof o.e === 'string' && typeof o.k === 'string' && (o.op === 'put' || o.op === 'del') && typeof o.hlc === 'string') {
        if (o.dev !== owner || parsed.ops.length >= MAX_FILE_OPS) {
          parsed.rejected++
          continue
        }
        parsed.ops.push({ e: o.e, k: o.k, op: o.op, hlc: o.hlc, d: o.d ?? null })
      }
    } catch {
      // linha ruim (arquivo cortado): as outras valem
    }
  }
  return parsed
}

interface LogRow {
  e: string
  k: string
  op: string
  hlc: string
  d: string | null
}

/** Estado completo do banco (a última operação de cada linha) para o `snapshot-*` que substitui os logs `covers`. */
export function buildSnapshot(db: Database, self: string, covers: string[]): string {
  const lines = [JSON.stringify({ snapshot: 1, dev: self, covers })]
  const emit = (r: LogRow) => lines.push(JSON.stringify({ hlc: r.hlc, dev: self, e: r.e, k: r.k, op: r.op, d: r.d === null ? null : JSON.parse(r.d) }))
  for (const r of db.prepare("SELECT e, k, op, hlc, d FROM sync_log WHERE op = 'del' OR d IS NOT NULL ORDER BY seq").all() as unknown as LogRow[]) emit(r)
  // Revisões e sessões não guardam o conteúdo no log depois de enviadas: vem das tabelas próprias.
  const review = `SELECT 'review' AS e, r.sync_id AS k, 'put' AS op, l.hlc AS hlc, ${REVIEW_DATA} AS d FROM ${REVIEW_FROM} JOIN sync_log l ON l.e = 'review' AND l.k = r.sync_id WHERE l.op = 'put' AND l.d IS NULL`
  const session = `SELECT 'study_session' AS e, s.sync_id AS k, 'put' AS op, l.hlc AS hlc, ${SESSION_DATA} AS d FROM study_sessions s JOIN sync_log l ON l.e = 'study_session' AND l.k = s.sync_id WHERE l.op = 'put' AND l.d IS NULL`
  for (const r of db.prepare(review).all() as unknown as LogRow[]) emit(r)
  for (const r of db.prepare(session).all() as unknown as LogRow[]) emit(r)
  return lines.join('\n') + '\n'
}

interface Round {
  db: Database
  transport: SyncTransport
  summary: SyncSummary
  now: () => number
  budget: { left: number; exhausted: boolean }
}

/** Aplica o conteúdo de um arquivo já baixado, em lotes. */
function applyText(round: Round, peer: Peer, file: PeerFile, text: string): ParsedFile {
  if (text.length > MAX_FILE_BYTES) {
    round.summary.rejected++
    round.summary.warnings.push(`O arquivo ${file.name} de ${peer.nickname || peer.deviceId.slice(0, 8)} é grande demais e foi ignorado.`)
    return { ops: [], rejected: 0, covers: [] }
  }
  const parsed = parseLogFile(text, peer.deviceId)
  for (let i = 0; i < parsed.ops.length; i += BATCH) {
    const r = applyRemoteOps(round.db, parsed.ops.slice(i, i + BATCH), { now: round.now })
    round.summary.pulled += r.applied
    round.summary.rejected += r.rejected
  }
  round.summary.rejected += parsed.rejected
  return parsed
}

/** Lê e aplica o que um outro dispositivo publicou. Erro de um arquivo não interrompe a rodada. */
async function pullPeer(round: Round, peer: Peer): Promise<void> {
  const { db, transport, summary } = round
  const who = peer.nickname || peer.deviceId.slice(0, 8)
  const seen = new Set((db.prepare('SELECT file FROM sync_cursors WHERE device_id = ?').all(peer.deviceId) as { file: string }[]).map((r) => r.file))
  const markSeen = db.prepare('INSERT OR REPLACE INTO sync_cursors (device_id, file, position) VALUES (?, ?, 1)')
  const fail = (file: PeerFile, error: unknown) => summary.failed.push(`${who}: ${file.name} (${message(error)})`)

  // Arquivos que não aparecem mais (compactados por quem os escreveu) saem do cursor.
  const listed = new Set(peer.files.map((f) => f.id))
  const prune = db.prepare('DELETE FROM sync_cursors WHERE device_id = ? AND file = ?')
  for (const id of seen) if (!listed.has(id)) prune.run(peer.deviceId, id)

  /** Baixa (com limite de tamanho e de volume por rodada) e aplica; marca como lido só depois de aplicar. */
  const take = async (files: PeerFile[]): Promise<{ file: PeerFile; parsed: ParsedFile }[]> => {
    const done: { file: PeerFile; parsed: ParsedFile }[] = []
    for (let i = 0; i < files.length && !round.budget.exhausted; i += READ_CONCURRENCY) {
      const chunk: PeerFile[] = []
      for (const file of files.slice(i, i + READ_CONCURRENCY)) {
        if ((file.size ?? 0) > MAX_FILE_BYTES) {
          summary.rejected++
          summary.warnings.push(`O arquivo ${file.name} de ${who} é grande demais e foi ignorado.`)
          markSeen.run(peer.deviceId, file.id)
          continue
        }
        if (round.budget.left < (file.size ?? 0)) {
          round.budget.exhausted = true // o resto fica para a próxima rodada
          break
        }
        round.budget.left -= file.size ?? 0
        chunk.push(file)
      }
      // Baixa vários ao mesmo tempo, mas aplica na ordem do nome.
      const texts = await Promise.allSettled(chunk.map((f) => transport.readLog(f)))
      for (const [j, file] of chunk.entries()) {
        const got = texts[j]
        if (got.status === 'rejected') {
          fail(file, got.reason)
          continue
        }
        try {
          const parsed = applyText(round, peer, file, got.value)
          markSeen.run(peer.deviceId, file.id) // só depois de aplicar com sucesso
          done.push({ file, parsed })
        } catch (error) {
          fail(file, error)
        }
      }
    }
    return done
  }

  const files = peer.files.filter((f) => kindOf(f.name) !== null)
  // Só o snapshot mais novo vale; ele diz quais logs já cobre (não precisam ser lidos).
  const snapshot = files.filter((f) => kindOf(f.name) === 'snapshot').sort((a, b) => b.name.localeCompare(a.name))[0]
  if (snapshot && !seen.has(snapshot.id)) {
    const [result] = await take([snapshot])
    if (result) {
      const covers = new Set(result.parsed.covers)
      for (const f of files) {
        if (kindOf(f.name) === 'log' && covers.has(f.name)) {
          markSeen.run(peer.deviceId, f.id)
          seen.add(f.id)
        }
      }
    }
  }
  const logs = files.filter((f) => kindOf(f.name) === 'log' && !seen.has(f.id)).sort((a, b) => a.name.localeCompare(b.name))
  await take(logs)
}

/** Compacta os logs próprios em um snapshot quando passam de `COMPACT_AFTER_FILES` (docs/SYNC.md §4). */
async function compactOwn(round: Round, self: string): Promise<void> {
  const { transport, db, summary } = round
  if (!transport.ownFiles || !transport.deleteFile) return
  const own = await transport.ownFiles(self)
  const logs = own.filter((f) => kindOf(f.name) === 'log')
  if (logs.length < COMPACT_AFTER_FILES) return
  const content = buildSnapshot(db, self, logs.map((f) => f.name))
  if (content.length > MAX_FILE_BYTES - 1024 * 1024) {
    summary.warnings.push('O estado da sincronização é grande demais para compactar os arquivos do Drive.')
    return
  }
  await transport.writeLog(self, `snapshot-${syncClock(db).current()}-${randomBytes(4).toString('hex')}.jsonl`, content)
  // O snapshot já está gravado: apagar o que ele substitui é só faxina (o que falhar sai na próxima compactação).
  for (const file of own.filter((f) => kindOf(f.name) !== null)) await transport.deleteFile(self, file).catch(() => undefined)
  summary.compacted = true
}

/** Uma rodada: lê o que os outros dispositivos fizeram, aplica, e envia o que este fez. */
export async function runSync(db: Database, transport: SyncTransport, options: { nickname: string; now?: () => number }): Promise<SyncSummary> {
  const self = deviceId(db) // grava o id do dispositivo antes de qualquer envio
  seedSyncLogOnce(db)
  captureSchedBases(db) // cartas com agendamento que as revisões não explicam levam o ponto de partida
  await transport.announce(self, { protocol: SYNC_PROTOCOL, nickname: options.nickname })

  const now = options.now ?? Date.now
  const summary: SyncSummary = { pulled: 0, pushed: 0, deferred: 0, peers: 0, tooNew: [], rejected: 0, failed: [], warnings: [], compacted: false, at: Math.floor(now() / 1000) }
  const round: Round = { db, transport, summary, now, budget: { left: MAX_ROUND_BYTES, exhausted: false } }

  // Um problema ao ler os outros dispositivos nunca impede o envio do que este fez.
  let peers: Peer[] = []
  try {
    peers = await transport.peers(self)
  } catch (error) {
    summary.warnings.push(`Não foi possível ver os outros dispositivos agora: ${message(error)}`)
  }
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
    try {
      await pullPeer(round, peer)
    } catch (error) {
      summary.warnings.push(`Não foi possível ler ${peer.nickname || peer.deviceId.slice(0, 8)}: ${message(error)}`)
    }
  }
  retryDeferred(db)
  summary.deferred = (db.prepare('SELECT COUNT(*) AS n FROM sync_deferred').get() as { n: number }).n

  if (summary.failed.length > 0) {
    summary.warnings.push(`${summary.failed.length} arquivo(s) de outros dispositivos não puderam ser lidos e serão tentados de novo: ${summary.failed[0]}`)
  }
  if (summary.rejected > 0) {
    summary.warnings.push(`${summary.rejected} operação(ões) de outros dispositivos foram ignoradas (relógio errado, tamanho ou origem inválida).`)
  }
  if (round.budget.exhausted) summary.warnings.push('Há muito a baixar: o restante continua na próxima sincronização.')

  for (;;) {
    const ops = pendingOps(db, BATCH)
    if (ops.length === 0) break
    // Nome único por envio: um reenvio depois de uma resposta perdida nunca repete o nome de outro arquivo (docs/SYNC.md §4).
    const name = `log-${ops[0].hlc}-${randomBytes(4).toString('hex')}.jsonl`
    await transport.writeLog(self, name, ops.map((o) => JSON.stringify({ hlc: o.hlc, dev: self, e: o.e, k: o.k, op: o.op, d: o.d })).join('\n') + '\n')
    markSent(db, ops)
    summary.pushed += ops.length
  }
  if (summary.pushed > 0) {
    try {
      await compactOwn(round, self)
    } catch (error) {
      summary.warnings.push(`Não foi possível compactar os arquivos do Drive agora: ${message(error)}`)
    }
  }
  persistSyncState(db)
  setInternal(db, 'sync.lastAt', summary.at)
  return summary
}
