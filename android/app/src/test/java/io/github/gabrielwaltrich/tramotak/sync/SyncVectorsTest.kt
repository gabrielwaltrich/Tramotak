package io.github.gabrielwaltrich.tramotak.sync

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/** Roda os mesmos vetores do desktop (tests/sync-vectors): mesmas operações, mesmo estado, em qualquer ordem. */
class SyncVectorsTest {
    /** Banco de mentira só com anotações e progresso, o que os vetores atuais cobrem. */
    private class MemoryStore(private val lessons: Set<Pair<String, String>>) : VersionStore {
        val notes = sortedMapOf<String, Map<String, Any?>>()
        val progress = sortedMapOf<String, Map<String, Any?>>()
        private val versions = mutableMapOf<Pair<String, String>, String>()
        private val deferredOps = mutableMapOf<Pair<String, String>, RemoteOp>()

        override suspend fun version(entity: String, key: String) = versions[entity to key]
        override suspend fun record(op: RemoteOp) { versions[op.e to op.k] = op.hlc }
        override suspend fun defer(op: RemoteOp) { deferredOps[op.e to op.k] = op }
        override suspend fun undefer(entity: String, key: String) { deferredOps.remove(entity to key) }

        private fun lesson(ref: JsonObject?): Pair<String, String>? {
            val pair = (ref?.str("c") ?: return null) to (ref.str("r") ?: return null)
            return pair.takeIf { it in lessons }
        }

        val appliers: Map<String, EntityApplier> = mapOf(
            "note" to EntityApplier { op ->
                if (op.isDelete) {
                    notes.remove(op.k)
                    return@EntityApplier Outcome.APPLIED
                }
                val d = op.d ?: return@EntityApplier Outcome.SKIPPED
                if (lesson(d.obj("lesson")) == null) return@EntityApplier Outcome.DEFERRED
                notes[op.k] = mapOf("sync_id" to op.k, "body_md" to d.str("body"), "timestamp_sec" to d.double("ts"))
                Outcome.APPLIED
            },
            "lesson_progress" to EntityApplier { op ->
                val d = op.d ?: return@EntityApplier Outcome.SKIPPED
                val l = lesson(d) ?: return@EntityApplier Outcome.DEFERRED
                progress[l.second] = mapOf(
                    "rel" to l.second, "position_sec" to d.double("pos"), "completed_at" to d.long("done"), "favorite" to (d.long("fav") ?: 0L),
                )
                Outcome.APPLIED
            },
        )
    }

    private fun normalize(v: Any?): Any? = when (v) {
        is Number -> v.toDouble()
        else -> v
    }

    private fun expected(rows: JsonArray): List<Map<String, Any?>> = rows.map { row ->
        row.jsonObject.mapValues { (_, value) ->
            when (value) {
                is JsonNull -> null
                is JsonPrimitive -> if (value.isString) value.content else value.content.toDouble()
                else -> null
            }
        }
    }

    /** Vetores que exigem entidades que o Android ainda não aplica (`requires`) só são guardados, não avaliados. */
    private val files = listOf("notes-and-progress.json", "hardening.json", "flashcards.json")

    @Test
    fun vetoresCompartilhadosComODesktop() = runBlocking {
        for (file in files) {
            val text = javaClass.classLoader!!.getResourceAsStream(file)!!.bufferedReader().readText()
            val vector = Json.parseToJsonElement(text).jsonObject
            if (vector.containsKey("requires")) continue
            val now = vector["now"]?.jsonPrimitive?.content?.toLong()
            val lessons = vector["seed"]!!.jsonObject["courses"]!!.jsonArray.flatMap { c ->
                c.jsonObject["lessons"]!!.jsonArray.map { c.jsonObject["root"]!!.jsonPrimitive.content to it.jsonPrimitive.content }
            }.toSet()

            for (scenario in vector["scenarios"]!!.jsonArray.map { it.jsonObject }) {
                val ops = scenario["ops"]!!.jsonArray.map { OpsJson.parseOp(it.toString())!! }
                val want = scenario["expect"]!!.jsonObject
                val name = "$file: ${scenario["name"]!!.jsonPrimitive.content}"
                for (order in listOf(ops, ops.reversed())) {
                    val store = MemoryStore(lessons)
                    val applier = if (now == null) SyncApplier(store, store.appliers) else SyncApplier(store, store.appliers, now = { now })
                    val first = applier.apply(order)
                    applier.apply(order) // repetir não muda nada
                    want["rejected"]?.let { assertEquals(name, it.jsonPrimitive.content.toInt(), first.rejected) }
                    want["notes"]?.let { assertEquals(name, expected(it.jsonArray), store.notes.values.map { n -> n.mapValues { (_, v) -> normalize(v) } }) }
                    want["lesson_progress"]?.let { assertEquals(name, expected(it.jsonArray), store.progress.values.map { n -> n.mapValues { (_, v) -> normalize(v) } }) }
                }
            }
        }
    }
}
