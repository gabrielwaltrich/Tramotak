package io.github.gabrielwaltrich.tramotak.sync

import io.github.gabrielwaltrich.tramotak.drive.DriveApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

const val SYNC_FOLDER_PREFIX = "Tramotak Sync · "

/**
 * Cada dispositivo escreve só na própria pasta (escopo `drive.file`) e lê as dos outros (`drive.readonly`).
 * Porta de `src/main/sync/driveTransport.ts`.
 */
class DriveSyncTransport(private val api: DriveApi, private val savedFolder: SavedValue) : SyncTransport {
    interface SavedValue {
        suspend fun get(): String?
        suspend fun set(value: String)
    }

    private var folder: String? = null

    private suspend fun own(self: String): String {
        folder?.let { return it }
        val id = api.ensureFolder("$SYNC_FOLDER_PREFIX${self.take(8)}", savedFolder.get())
        savedFolder.set(id)
        return id.also { folder = it }
    }

    override suspend fun announce(self: String, protocol: Int, nickname: String) {
        val f = own(self)
        if (api.files(f).any { it.name == "meta.json" }) return
        val meta = JsonObject(mapOf("device" to JsonPrimitive(self), "protocol" to JsonPrimitive(protocol), "nickname" to JsonPrimitive(nickname)))
        api.upload("meta.json", f, meta.toString().toByteArray())
    }

    override suspend fun peers(self: String): List<Peer> {
        val mine = own(self)
        val out = mutableListOf<Peer>()
        for (folder in api.foldersNamed(SYNC_FOLDER_PREFIX)) {
            if (folder.id == mine || !folder.ownedByMe) continue
            val files = api.files(folder.id)
            val metaFile = files.firstOrNull { it.name == "meta.json" } ?: continue
            val meta = runCatching { Json.parseToJsonElement(api.readText(metaFile.id)).jsonObject }.getOrNull() ?: continue
            val device = meta["device"]?.jsonPrimitive?.contentOrNull ?: continue
            if (device == self || !Regex("^[0-9a-f]{32}$").matches(device)) continue
            // Protocolo fora da faixa: pasta de terceiros ou estragada.
            val protocol = if (meta.containsKey("protocol")) meta["protocol"]?.jsonPrimitive?.intOrNull ?: continue else 1
            if (protocol !in 1..1000) continue
            out += Peer(
                deviceId = device,
                nickname = meta["nickname"]?.jsonPrimitive?.contentOrNull.orEmpty().take(40),
                protocol = protocol,
                files = files.filter { Regex("^(log|snapshot)-.+\\.jsonl$").matches(it.name) }.map { PeerFile(it.id, it.name, it.size) },
            )
        }
        return out
    }

    override suspend fun readLog(file: PeerFile): String = api.readText(file.id)

    override suspend fun writeLog(self: String, name: String, content: String) {
        api.upload(name, own(self), content.toByteArray())
    }

    override suspend fun ownFiles(self: String): List<PeerFile> =
        api.files(own(self)).map { PeerFile(it.id, it.name, it.size) }

    override suspend fun removeOwnFile(fileId: String) {
        api.deleteFile(fileId)
    }
}
