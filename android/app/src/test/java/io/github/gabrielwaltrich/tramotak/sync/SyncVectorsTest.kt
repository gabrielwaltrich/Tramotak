package io.github.gabrielwaltrich.tramotak.sync

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.RawSync
import io.github.gabrielwaltrich.tramotak.data.RoomAppliers
import io.github.gabrielwaltrich.tramotak.data.RoomVersionStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Roda TODOS os vetores compartilhados com o desktop (incluindo flashcards.json com replay FSRS no Room). */
@RunWith(RobolectricTestRunner::class)
class SyncVectorsTest {
    private val ctx: Context get() = ApplicationProvider.getApplicationContext()

    private fun expected(rows: JsonArray): List<Map<String, Any?>> = rows.map { row ->
        row.jsonObject.mapValues { (_, value) ->
            when (value) {
                is JsonNull -> null
                is JsonPrimitive -> if (value.isString) value.content else value.content.toDouble()
                else -> null
            }
        }
    }

    private val files = listOf("notes-and-progress.json", "hardening.json", "flashcards.json")

    @Test
    fun vetoresCompartilhadosComODesktop() = runBlocking {
        for (file in files) {
            val text = javaClass.classLoader!!.getResourceAsStream(file)!!.bufferedReader().readText()
            val vector = Json.parseToJsonElement(text).jsonObject
            val now = vector["now"]?.jsonPrimitive?.content?.toLong()
            val courses = vector["seed"]!!.jsonObject["courses"]!!.jsonArray

            for (scenario in vector["scenarios"]!!.jsonArray.map { it.jsonObject }) {
                val ops = scenario["ops"]!!.jsonArray.map { OpsJson.parseOp(it.toString())!! }
                val want = scenario["expect"]!!.jsonObject
                val name = "$file: ${scenario["name"]!!.jsonPrimitive.content}"
                for (order in listOf(ops, ops.reversed())) {
                    val db = Room.inMemoryDatabaseBuilder(ctx, AppDatabase::class.java).allowMainThreadQueries().build()
                    try {
                        for (c in courses) {
                            val root = c.jsonObject["root"]!!.jsonPrimitive.content
                            db.library().putCourse(CourseEntity(root, "Curso", "auto", "dot", 1))
                            val ls = c.jsonObject["lessons"]!!.jsonArray.mapIndexed { i, rel ->
                                LessonEntity(root, rel.jsonPrimitive.content, null, "L$i", "video", i, "f$i", 1, "v")
                            }
                            db.library().putLessons(ls)
                        }
                        val store = RoomVersionStore(db.sync(), RawSync(db))
                        val applier = if (now == null) SyncApplier(store, RoomAppliers(db).all) else SyncApplier(store, RoomAppliers(db).all, now = { now })
                        val first = applier.apply(order)
                        // Reaplicar adiadas (caso card chegue antes de deck ou review antes de card na ordem reversa).
                        repeat(3) {
                            val waiting = db.sync().deferred().map { RemoteOp(it.e, it.k, it.op, it.hlc, io.github.gabrielwaltrich.tramotak.data.parseJsonObject(it.d)) }
                            if (waiting.isNotEmpty()) applier.apply(waiting, reapply = true)
                        }
                        applier.apply(order) // idempotência

                        want["rejected"]?.let { assertEquals(name, it.jsonPrimitive.content.toInt(), first.rejected) }
                        want["notes"]?.let {
                            val got = db.study().allNotesSnapshot().sortedBy { n -> n.syncId }.map { n ->
                                mapOf<String, Any?>("sync_id" to n.syncId, "body_md" to n.body, "timestamp_sec" to n.timestampSec)
                            }
                            assertEquals(name, expected(it.jsonArray), got)
                        }
                        want["lesson_progress"]?.let {
                            val got = courses.flatMap { c ->
                                db.study().progressOfCourse(c.jsonObject["root"]!!.jsonPrimitive.content).first()
                            }.sortedBy { p -> p.lessonRel }.map { p ->
                                mapOf<String, Any?>(
                                    "rel" to p.lessonRel,
                                    "position_sec" to p.positionSec,
                                    "completed_at" to p.completedAt?.toDouble(),
                                    "favorite" to if (p.favorite) 1.0 else 0.0,
                                )
                            }
                            assertEquals(name, expected(it.jsonArray), got)
                        }
                        want["cards"]?.let {
                            val got = db.flash().allCardsSnapshot().sortedBy { c -> c.id }.map { c ->
                                mapOf<String, Any?>(
                                    "reps" to c.reps.toDouble(),
                                    "lapses" to c.lapses.toDouble(),
                                    "state" to c.state,
                                )
                            }
                            assertEquals(name, expected(it.jsonArray), got)
                        }
                    } finally {
                        db.close()
                    }
                }
            }
        }
    }
}
