package io.github.gabrielwaltrich.tramotak.sync

import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.RoomAppliers
import io.github.gabrielwaltrich.tramotak.data.RoomVersionStore
import io.github.gabrielwaltrich.tramotak.data.SyncCursorEntity
import io.github.gabrielwaltrich.tramotak.data.parseJsonObject

/** Versão do protocolo (docs/SYNC.md); outro dispositivo com versão maior é ignorado com aviso. */
const val SYNC_PROTOCOL = 1

class PeerFile(val id: String, val name: String)
class Peer(val deviceId: String, val nickname: String, val protocol: Int, val files: List<PeerFile>)

/** Onde as mudanças são trocadas (Google Drive; nos testes, uma pasta em memória). */
interface SyncTransport {
    suspend fun peers(self: String): List<Peer>
    suspend fun readLog(file: PeerFile): String
    suspend fun writeLog(self: String, name: String, content: String)
    suspend fun announce(self: String, protocol: Int, nickname: String)
}

data class SyncSummary(val pulled: Int, val pushed: Int, val deferred: Int, val peers: Int, val tooNew: List<String>)

/** Id do dispositivo e relógio, guardados no banco. */
class DeviceState(private val db: AppDatabase, val deviceId: String, val clock: HlcClock) {
    suspend fun persist() {
        db.sync().putKv(KvEntity("sync.deviceId", deviceId))
        db.sync().putKv(KvEntity("sync.hlc", clock.current()))
    }

    companion object {
        suspend fun load(db: AppDatabase, now: () -> Long = System::currentTimeMillis): DeviceState {
            val saved = db.sync().kv("sync.deviceId")
            val id = saved ?: java.util.UUID.randomUUID().toString().replace("-", "")
            val clock = HlcClock(HlcText.nodeOf(id), db.sync().kv("sync.hlc"), now)
            return DeviceState(db, id, clock).also { if (saved == null) it.persist() }
        }
    }
}

/** Uma rodada: lê o que os outros dispositivos fizeram, aplica, e envia o que este fez (porta de `sync/engine.ts`). */
class SyncRunner(
    private val db: AppDatabase,
    private val device: DeviceState,
    private val transport: SyncTransport,
    private val nickname: String,
) {
    private val sync get() = db.sync()
    private val applier = SyncApplier(RoomVersionStore(sync), RoomAppliers(db.library(), db.study()).all, clock = device.clock)

    suspend fun run(): SyncSummary {
        val self = device.deviceId
        transport.announce(self, SYNC_PROTOCOL, nickname)
        var pulled = 0
        var pushed = 0
        val tooNew = mutableListOf<String>()

        val peers = transport.peers(self)
        for (peer in peers) {
            if (peer.protocol > SYNC_PROTOCOL) {
                tooNew += peer.nickname.ifEmpty { peer.deviceId.take(8) }
                continue
            }
            // Arquivos já lidos nunca mudam: o cursor é só a lista dos nomes aplicados.
            for (file in peer.files.sortedBy { it.name }) {
                if (sync.seen(peer.deviceId, file.name) > 0) continue
                val ops = OpsJson.parseLog(transport.readLog(file))
                pulled += applier.apply(ops).applied
                sync.markSeen(SyncCursorEntity(peer.deviceId, file.name)) // só depois de aplicar
            }
        }
        retryDeferred()

        while (true) {
            val batch = sync.pending(2000)
            if (batch.isEmpty()) break
            val lines = batch.joinToString("\n", postfix = "\n") { OpsJson.toLine(RemoteOp(it.e, it.k, it.op, it.hlc, parseJsonObject(it.d)), self) }
            transport.writeLog(self, "log-${batch.first().hlc}.jsonl", lines)
            batch.forEach { sync.markSent(it.e, it.k, it.hlc) }
            pushed += batch.size
        }
        device.persist()
        return SyncSummary(pulled, pushed, sync.deferred().size, peers.size, tooNew)
    }

    /** Operações que esperavam o curso existir aqui (depois de importar ou reler um curso). */
    suspend fun retryDeferred() {
        repeat(4) {
            val waiting = sync.deferred().map { RemoteOp(it.e, it.k, it.op, it.hlc, parseJsonObject(it.d)) }
            if (waiting.isEmpty() || applier.apply(waiting).applied == 0) return
        }
    }
}
