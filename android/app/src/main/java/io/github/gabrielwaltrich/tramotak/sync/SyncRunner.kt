package io.github.gabrielwaltrich.tramotak.sync

import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.RoomAppliers
import io.github.gabrielwaltrich.tramotak.data.RawSync
import io.github.gabrielwaltrich.tramotak.data.RoomVersionStore
import io.github.gabrielwaltrich.tramotak.data.SyncCursorEntity
import io.github.gabrielwaltrich.tramotak.data.parseJsonObject
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/** Versão do protocolo (docs/SYNC.md); outro dispositivo com versão maior é ignorado com aviso. */
const val SYNC_PROTOCOL = 1

class PeerFile(val id: String, val name: String, val size: Long = 0)
class Peer(val deviceId: String, val nickname: String, val protocol: Int, val files: List<PeerFile>)

/** Onde as mudanças são trocadas (Google Drive; nos testes, uma pasta em memória). */
interface SyncTransport {
    suspend fun peers(self: String): List<Peer>
    suspend fun readLog(file: PeerFile): String
    /** Grava um arquivo novo (nunca sobrescreve) na pasta deste dispositivo. */
    suspend fun writeLog(self: String, name: String, content: String)
    suspend fun announce(self: String, protocol: Int, nickname: String)
    suspend fun ownFiles(self: String): List<PeerFile> = emptyList()
    suspend fun removeOwnFile(fileId: String) {}
}

/**
 * `rejected`: operações ignoradas (relógio errado, origem inválida, arquivo grande demais). `failed`: arquivos que não
 * puderam ser lidos (tentados de novo na próxima rodada). `warnings`: textos para mostrar ao usuário.
 */
data class SyncSummary(
    val pulled: Int,
    val pushed: Int,
    val deferred: Int,
    val peers: Int,
    val tooNew: List<String>,
    val rejected: Int = 0,
    val failed: List<String> = emptyList(),
    val warnings: List<String> = emptyList(),
)

/** Limites de leitura (docs/SYNC.md §7): um arquivo de outro dispositivo nunca é confiável. */
const val MAX_FILE_BYTES = 32L * 1024 * 1024
const val MAX_ROUND_BYTES = 256L * 1024 * 1024
const val MAX_FILE_OPS = 250_000

/**
 * Versão dos appliers (entidades que este app aplica). Quando sobe, os cursores são zerados e os logs relidos (aplicar é
 * idempotente): assim um applier novo enxerga o histórico que antes só foi guardado.
 */
const val APPLIERS_VERSION = 2

private fun kindOf(name: String): String? = when {
    Regex("^log-.+\\.jsonl$").matches(name) -> "log"
    Regex("^snapshot-.+\\.jsonl$").matches(name) -> "snapshot"
    else -> null
}

internal class ParsedFile(val ops: List<RemoteOp>, val rejected: Int, val covers: Set<String>)

/** Lê um log ou snapshot; linha que diga ser de outro dispositivo que não o dono da pasta é descartada. */
internal fun parseLogFile(text: String, owner: String): ParsedFile {
    val ops = mutableListOf<RemoteOp>()
    var rejected = 0
    var covers = emptySet<String>()
    for (line in text.lineSequence()) {
        if (line.isBlank()) continue
        val o = runCatching { Json.parseToJsonElement(line).jsonObject }.getOrNull() ?: continue
        if (o.containsKey("snapshot")) {
            covers = (o["covers"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull }?.toSet().orEmpty()
            continue
        }
        val op = OpsJson.parseOp(line) ?: continue
        if (o.str("dev") != owner || ops.size >= MAX_FILE_OPS) {
            rejected++
            continue
        }
        ops += op
    }
    return ParsedFile(ops, rejected, covers)
}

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
    private val now: () -> Long = System::currentTimeMillis,
    private val newSuffix: () -> String = { java.util.UUID.randomUUID().toString().replace("-", "").take(8) },
) {
    private val sync get() = db.sync()
    private val raw = RawSync(db)
    private val applier = SyncApplier(RoomVersionStore(sync, raw), RoomAppliers(db).all, clock = device.clock, now = now)

    private class Budget(var left: Long, var exhausted: Boolean = false)

    suspend fun run(): SyncSummary {
        val self = device.deviceId
        // Um applier novo precisa reler o histórico que antes só foi guardado.
        if (sync.kv("sync.appliersVersion") != APPLIERS_VERSION.toString()) {
            raw.clearCursors()
            sync.putKv(KvEntity("sync.appliersVersion", APPLIERS_VERSION.toString()))
        }
        transport.announce(self, SYNC_PROTOCOL, nickname)
        var pulled = 0
        var pushed = 0
        var rejected = 0
        val failed = mutableListOf<String>()
        val warnings = mutableListOf<String>()
        val tooNew = mutableListOf<String>()
        val budget = Budget(MAX_ROUND_BYTES)

        // Um problema ao ler os outros dispositivos nunca impede o envio do que este fez.
        val peers = runCatching { transport.peers(self) }.getOrElse {
            warnings += "Não foi possível ver os outros dispositivos agora: ${it.message}"
            emptyList()
        }
        for (peer in peers) {
            if (peer.protocol > SYNC_PROTOCOL) {
                tooNew += peer.nickname.ifEmpty { peer.deviceId.take(8) }
                continue
            }
            val who = peer.nickname.ifEmpty { peer.deviceId.take(8) }
            val seen = raw.seenIds(peer.deviceId).toMutableSet()
            val listed = peer.files.map { it.id }.toSet()
            // Arquivos que sumiram da pasta (compactados por quem os escreveu) saem do cursor.
            seen.filter { it !in listed }.forEach { raw.forgetCursor(peer.deviceId, it) }

            /** Baixa (com limites) e aplica em ordem; só marca como lido depois de aplicar. Devolve o que foi lido. */
            suspend fun take(files: List<PeerFile>): List<Pair<PeerFile, ParsedFile>> {
                val done = mutableListOf<Pair<PeerFile, ParsedFile>>()
                for (file in files) {
                    if (budget.exhausted) break
                    if (file.size > MAX_FILE_BYTES) {
                        rejected++
                        warnings += "O arquivo ${file.name} de $who é grande demais e foi ignorado."
                        sync.markSeen(SyncCursorEntity(peer.deviceId, file.id))
                        continue
                    }
                    if (budget.left < file.size) {
                        budget.exhausted = true
                        break
                    }
                    budget.left -= file.size
                    try {
                        val text = transport.readLog(file)
                        val parsed = if (text.length > MAX_FILE_BYTES) {
                            rejected++
                            warnings += "O arquivo ${file.name} de $who é grande demais e foi ignorado."
                            ParsedFile(emptyList(), 0, emptySet())
                        } else parseLogFile(text, peer.deviceId)
                        val r = applier.apply(parsed.ops)
                        pulled += r.applied
                        rejected += r.rejected + parsed.rejected
                        sync.markSeen(SyncCursorEntity(peer.deviceId, file.id)) // só depois de aplicar
                        done += file to parsed
                    } catch (e: Exception) {
                        failed += "$who: ${file.name} (${e.message})"
                    }
                }
                return done
            }

            val files = peer.files.filter { kindOf(it.name) != null }
            // Só o snapshot mais novo vale; ele diz quais logs já cobre.
            val snapshot = files.filter { kindOf(it.name) == "snapshot" }.maxByOrNull { it.name }
            if (snapshot != null && snapshot.id !in seen) {
                take(listOf(snapshot)).firstOrNull()?.let { (_, parsed) ->
                    for (f in files) if (kindOf(f.name) == "log" && f.name in parsed.covers) {
                        sync.markSeen(SyncCursorEntity(peer.deviceId, f.id))
                        seen += f.id
                    }
                }
            }
            take(files.filter { kindOf(it.name) == "log" && it.id !in seen }.sortedBy { it.name })
        }
        retryDeferred()

        if (failed.isNotEmpty()) warnings += "${failed.size} arquivo(s) de outros dispositivos não puderam ser lidos e serão tentados de novo: ${failed.first()}"
        if (rejected > 0) warnings += "$rejected operação(ões) de outros dispositivos foram ignoradas (relógio errado, tamanho ou origem inválida)."
        if (budget.exhausted) warnings += "Há muito a baixar: o restante continua na próxima sincronização."

        while (true) {
            val batch = sync.pending(2000)
            if (batch.isEmpty()) break
            val lines = batch.joinToString("\n", postfix = "\n") { OpsJson.toLine(RemoteOp(it.e, it.k, it.op, it.hlc, parseJsonObject(it.d)), self) }
            // Nome único por envio: um reenvio depois de uma resposta perdida nunca repete o nome de outro arquivo (docs/SYNC.md §4).
            transport.writeLog(self, "log-${batch.first().hlc}-${newSuffix()}.jsonl", lines)
            batch.forEach { sync.markSent(it.e, it.k, it.hlc) }
            pushed += batch.size
        }
        compactIfNeeded(self)
        device.persist()
        return SyncSummary(pulled, pushed, raw.deferredCount(), peers.size, tooNew, rejected, failed, warnings)
    }

    /** Compacta os logs próprios num snapshot quando a pasta passa de 50 logs (docs/SYNC.md §4 / issue 008). */
    private suspend fun compactIfNeeded(self: String) {
        val own = runCatching { transport.ownFiles(self) }.getOrNull() ?: return
        val logs = own.filter { kindOf(it.name) == "log" }.sortedBy { it.name }
        if (logs.size <= 50) return
        val oldSnaps = own.filter { kindOf(it.name) == "snapshot" }
        val entries = sync.allLog().filter { it.d != null || it.op == "del" }
        val coversJson = logs.joinToString(",") { kotlinx.serialization.json.JsonPrimitive(it.name).toString() }
        val header = """{"snapshot":1,"dev":${kotlinx.serialization.json.JsonPrimitive(self)},"covers":[$coversJson]}"""
        val body = buildString {
            append(header).append('\n')
            for (it in entries) {
                append(OpsJson.toLine(RemoteOp(it.e, it.k, it.op, it.hlc, parseJsonObject(it.d)), self)).append('\n')
            }
        }
        val hlc = entries.lastOrNull()?.hlc ?: device.clock.tick()
        transport.writeLog(self, "snapshot-$hlc-${newSuffix()}.jsonl", body)
        for (old in logs + oldSnaps) runCatching { transport.removeOwnFile(old.id) }
    }

    /** Operações que esperavam o curso existir aqui (depois de importar ou reler um curso). */
    suspend fun retryDeferred() {
        repeat(4) {
            val waiting = sync.deferred().map { RemoteOp(it.e, it.k, it.op, it.hlc, parseJsonObject(it.d)) }
            if (waiting.isEmpty() || applier.apply(waiting, reapply = true).applied == 0) return
        }
    }
}
