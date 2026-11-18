package io.github.gabrielwaltrich.tramotak.data

import io.github.gabrielwaltrich.tramotak.sync.EntityApplier
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import io.github.gabrielwaltrich.tramotak.sync.Outcome
import io.github.gabrielwaltrich.tramotak.sync.RemoteOp
import io.github.gabrielwaltrich.tramotak.sync.VersionStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/** Versões das linhas e operações adiadas, guardadas no Room. */
class RoomVersionStore(private val sync: SyncDao) : VersionStore {
    override suspend fun version(entity: String, key: String): String? = sync.version(entity, key)

    override suspend fun record(op: RemoteOp) =
        sync.putLog(SyncLogEntity(op.e, op.k, op.op, op.hlc, op.d?.toString(), sent = true))

    override suspend fun defer(op: RemoteOp) {
        val current = sync.deferred().firstOrNull { it.e == op.e && it.k == op.k }
        if (current == null || current.hlc < op.hlc) sync.putDeferred(SyncDeferredEntity(op.e, op.k, op.op, op.hlc, op.d?.toString()))
    }

    override suspend fun undefer(entity: String, key: String) = sync.deleteDeferred(entity, key)
}

/** Aplica anotações e progresso vindos de outro dispositivo (mesmas regras do desktop). */
class RoomAppliers(private val library: LibraryDao, private val study: StudyDao) {
    val all: Map<String, EntityApplier> = mapOf(
        "note" to EntityApplier { op ->
            if (op.isDelete) {
                study.deleteNote(op.k)
                return@EntityApplier Outcome.APPLIED
            }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val (course, rel) = SyncJson.lessonRef(d) ?: return@EntityApplier Outcome.SKIPPED
            if (library.lesson(course, rel) == null) return@EntityApplier Outcome.DEFERRED
            study.putNote(SyncJson.toNote(op.k, d, course, rel))
            Outcome.APPLIED
        },
        // O progresso nunca é apagado por sincronização.
        "lesson_progress" to EntityApplier { op ->
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val (course, rel) = SyncJson.lessonRef(d) ?: return@EntityApplier Outcome.SKIPPED
            if (library.lesson(course, rel) == null) return@EntityApplier Outcome.DEFERRED
            study.putProgress(SyncJson.toProgress(d, course, rel))
            Outcome.APPLIED
        },
    )
}

/** Escritas locais que também entram na fila de envio (docs/SYNC.md §6): cada mudança carimba uma operação. */
class SyncRecorder(private val sync: SyncDao, private val clock: HlcClock) {
    suspend fun put(entity: String, key: String, data: JsonObject) =
        sync.putLog(SyncLogEntity(entity, key, "put", clock.tick(), data.toString(), sent = false))

    suspend fun delete(entity: String, key: String) =
        sync.putLog(SyncLogEntity(entity, key, "del", clock.tick(), null, sent = false))
}

internal fun parseJsonObject(text: String?): JsonObject? = text?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
