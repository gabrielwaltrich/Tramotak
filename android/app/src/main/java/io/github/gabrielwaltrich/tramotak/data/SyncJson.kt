package io.github.gabrielwaltrich.tramotak.data

import io.github.gabrielwaltrich.tramotak.sync.double
import io.github.gabrielwaltrich.tramotak.sync.long
import io.github.gabrielwaltrich.tramotak.sync.obj
import io.github.gabrielwaltrich.tramotak.sync.str
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Formato das linhas no log, igual ao do desktop (src/main/db/syncTriggers.ts). */
object SyncJson {
    private fun num(v: Number?) = if (v == null) JsonNull else JsonPrimitive(v)
    private fun text(v: String?) = if (v == null) JsonNull else JsonPrimitive(v)

    fun note(n: NoteEntity): JsonObject = JsonObject(
        mapOf(
            "lesson" to JsonObject(mapOf("c" to JsonPrimitive(n.courseId), "r" to JsonPrimitive(n.lessonRel))),
            "ts" to num(n.timestampSec),
            "body" to JsonPrimitive(n.body),
            "page" to num(n.page),
            "asset" to text(n.asset),
            "created" to JsonPrimitive(n.createdAt),
            "updated" to JsonPrimitive(n.updatedAt),
        ),
    )

    fun progress(p: ProgressEntity): JsonObject = JsonObject(
        mapOf(
            "c" to JsonPrimitive(p.courseId),
            "r" to JsonPrimitive(p.lessonRel),
            "pos" to JsonPrimitive(p.positionSec),
            "dur" to num(p.durationSec),
            "done" to num(p.completedAt),
            "fav" to JsonPrimitive(if (p.favorite) 1 else 0),
            "last" to num(p.lastWatchedAt),
        ),
    )

    fun progressKey(courseId: String, lessonRel: String) = "$courseId|$lessonRel"

    fun toNote(syncId: String, d: JsonObject, courseId: String, lessonRel: String) = NoteEntity(
        syncId = syncId,
        courseId = courseId,
        lessonRel = lessonRel,
        timestampSec = d.double("ts"),
        body = d.str("body") ?: "",
        page = d.long("page")?.toInt(),
        asset = d.str("asset"),
        createdAt = d.long("created") ?: 0,
        updatedAt = d.long("updated") ?: 0,
    )

    fun toProgress(d: JsonObject, courseId: String, lessonRel: String) = ProgressEntity(
        courseId = courseId,
        lessonRel = lessonRel,
        positionSec = d.double("pos") ?: 0.0,
        durationSec = d.double("dur"),
        completedAt = d.long("done"),
        favorite = (d.long("fav") ?: 0L) != 0L,
        lastWatchedAt = d.long("last"),
    )

    fun lessonRef(d: JsonObject): Pair<String, String>? {
        val ref = d.obj("lesson") ?: d
        val c = ref.str("c") ?: return null
        val r = ref.str("r") ?: return null
        return c to r
    }
}
