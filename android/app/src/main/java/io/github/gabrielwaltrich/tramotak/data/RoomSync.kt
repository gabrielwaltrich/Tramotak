package io.github.gabrielwaltrich.tramotak.data

import io.github.gabrielwaltrich.tramotak.sync.EntityApplier
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import io.github.gabrielwaltrich.tramotak.sync.Outcome
import io.github.gabrielwaltrich.tramotak.sync.RemoteOp
import io.github.gabrielwaltrich.tramotak.sync.VersionStore
import io.github.gabrielwaltrich.tramotak.sync.double
import io.github.gabrielwaltrich.tramotak.sync.long
import io.github.gabrielwaltrich.tramotak.sync.obj
import io.github.gabrielwaltrich.tramotak.sync.str
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/**
 * Consultas diretas (SQL) que o `SyncDao` não tem: só toca tabelas de sync.
 */
class RawSync(db: AppDatabase) {
    private val sql get() = dbRef.openHelper.writableDatabase
    private val dbRef = db

    private fun <T> rows(query: String, args: Array<String> = emptyArray(), read: (android.database.Cursor) -> T): List<T> =
        sql.query(query, args).use { c ->
            val out = mutableListOf<T>()
            while (c.moveToNext()) out += read(c)
            out
        }

    fun deferredHlc(e: String, k: String): String? = rows("SELECT hlc FROM sync_deferred WHERE e = ? AND k = ?", arrayOf(e, k)) { it.getString(0) }.firstOrNull()

    fun deletedHere(e: String, k: String): Boolean = rows("SELECT 1 FROM sync_log WHERE e = ? AND k = ? AND op = 'del'", arrayOf(e, k)) { 1 }.isNotEmpty()

    fun seenIds(device: String): Set<String> = rows("SELECT file FROM sync_cursor WHERE deviceId = ?", arrayOf(device)) { it.getString(0) }.toSet()

    fun forgetCursor(device: String, file: String) = sql.execSQL("DELETE FROM sync_cursor WHERE deviceId = ? AND file = ?", arrayOf(device, file))

    fun clearCursors() = sql.execSQL("DELETE FROM sync_cursor")

    fun deferredCount(): Int = rows("SELECT COUNT(*) FROM sync_deferred") { it.getInt(0) }.first()

    /** Operações adiadas agrupadas pelo curso de que dependem (`null`: o que não cita curso). */
    fun waitingByCourse(): List<Pair<String?, Int>> =
        rows("SELECT e, d FROM sync_deferred") { it.getString(0) to it.getString(1) }
            .groupingBy { (e, d) -> courseOf(e, d) }.eachCount().toList().sortedWith(compareBy({ it.first == null }, { it.first }))

    fun discardWaiting(course: String?): Int {
        val doomed = rows("SELECT e, k, d FROM sync_deferred") { Triple(it.getString(0), it.getString(1), it.getString(2)) }
            .filter { (e, _, d) -> courseOf(e, d) == course }
        doomed.forEach { (e, k, _) -> sql.execSQL("DELETE FROM sync_deferred WHERE e = ? AND k = ?", arrayOf(e, k)) }
        return doomed.size
    }

    /**
     * Sair da biblioteca deste aparelho não é apagar (docs/SYNC.md §6): guarda em `sync_deferred` a última versão das anotações
     * e do progresso do curso (ou só das aulas em [rels]) para voltarem quando o curso for importado de novo.
     */
    fun parkCourse(courseRoot: String, rels: Set<String>? = null): Int {
        var parked = 0
        for ((e, k, op, hlc, d) in rows("SELECT e, k, op, hlc, d FROM sync_log WHERE op = 'put' AND d IS NOT NULL AND e IN ('note', 'lesson_progress')") { listOf(it.getString(0), it.getString(1), it.getString(2), it.getString(3), it.getString(4)) }) {
            val data = parseJsonObject(d) ?: continue
            val ref = if (e == "note") data.obj("lesson") else data
            if (ref?.str("c") != courseRoot) continue
            if (rels != null && ref.str("r") !in rels) continue
            val current = deferredHlc(e, k)
            if (current == null || current < hlc) {
                sql.execSQL("INSERT OR REPLACE INTO sync_deferred (e, k, op, hlc, d) VALUES (?, ?, ?, ?, ?)", arrayOf(e, k, op, hlc, d))
            }
            parked++
        }
        return parked
    }

    /** Operações adiadas que dependiam de [deck] ou [card] excluídos nunca poderão ser aplicadas. */
    fun dropDependents(e: String, k: String) {
        if (e != "deck" && e != "card") return
        val rows = rows("SELECT e, k, d FROM sync_deferred WHERE e IN ('card', 'review')") { Triple(it.getString(0), it.getString(1), it.getString(2)) }
        val doomed = mutableSetOf<Pair<String, String>>()
        for ((de, dk, d) in rows) {
            val o = parseJsonObject(d) ?: continue
            if (e == "deck" && de == "card" && o.str("deck") == k) doomed += de to dk
            if (e == "card" && de == "review" && o.str("card") == k) doomed += de to dk
        }
        if (e == "deck") for ((de, dk, d) in rows) if (de == "review" && parseJsonObject(d)?.str("card") in doomed.map { it.second }) doomed += de to dk
        doomed.forEach { (de, dk) -> sql.execSQL("DELETE FROM sync_deferred WHERE e = ? AND k = ?", arrayOf(de, dk)) }
    }

    private fun courseOf(e: String, d: String?): String? {
        val o = parseJsonObject(d) ?: return null
        return when (e) {
            "note" -> o.obj("lesson")?.str("c")
            "lesson_progress" -> o.str("c")
            "deck" -> o.str("course")
            else -> null
        }
    }
}

/** Versões das linhas e operações adiadas, guardadas no Room. */
class RoomVersionStore(private val sync: SyncDao, private val raw: RawSync? = null) : VersionStore {
    override suspend fun version(entity: String, key: String): String? = sync.version(entity, key)

    override suspend fun record(op: RemoteOp) {
        val keep = if (op.e == "review" || op.e == "study_session") null else op.d?.toString()
        sync.putLog(SyncLogEntity(op.e, op.k, op.op, op.hlc, keep, sent = true))
        if (op.isDelete) raw?.dropDependents(op.e, op.k)
    }

    override suspend fun defer(op: RemoteOp) {
        val current = raw?.deferredHlc(op.e, op.k) ?: sync.deferred().firstOrNull { it.e == op.e && it.k == op.k }?.hlc
        if (current == null || current < op.hlc) sync.putDeferred(SyncDeferredEntity(op.e, op.k, op.op, op.hlc, op.d?.toString()))
    }

    override suspend fun undefer(entity: String, key: String) = sync.deleteDeferred(entity, key)
}

/** Lista branca de configurações sincronizáveis (nunca inclui chaves de API nem caminhos locais). */
private val SYNC_SAFE_SETTINGS = setOf("study.dailyGoalMin", "appearance.json", "pomodoro.settings")

/** Aplica todas as entidades sincronizáveis vindas de outro dispositivo (docs/SYNC.md §5 — P11). */
class RoomAppliers(private val db: AppDatabase) {
    private val library get() = db.library()
    private val study get() = db.study()
    private val flash get() = db.flash()
    private val raw by lazy { RawSync(db) }

    val all: Map<String, EntityApplier> = mapOf(
        "note" to EntityApplier { op ->
            if (op.isDelete) { study.deleteNote(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val (course, rel) = SyncJson.lessonRef(d) ?: return@EntityApplier Outcome.SKIPPED
            if (library.lesson(course, rel) == null) return@EntityApplier Outcome.DEFERRED
            study.putNote(SyncJson.toNote(op.k, d, course, rel))
            Outcome.APPLIED
        },
        "lesson_progress" to EntityApplier { op ->
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val (course, rel) = SyncJson.lessonRef(d) ?: return@EntityApplier Outcome.SKIPPED
            if (library.lesson(course, rel) == null) return@EntityApplier Outcome.DEFERRED
            study.putProgress(SyncJson.toProgress(d, course, rel))
            Outcome.APPLIED
        },
        "deck" to EntityApplier { op ->
            if (op.isDelete) {
                flash.cardsOfSnapshot(op.k).forEach { flash.deleteReviewsOfCard(it.id) }
                flash.deleteCardsOfDeck(op.k)
                flash.deleteDeckRow(op.k)
                return@EntityApplier Outcome.APPLIED
            }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            flash.putDeck(SyncJson.toDeck(op.k, d))
            Outcome.APPLIED
        },
        "card" to EntityApplier { op ->
            if (op.isDelete) {
                flash.deleteReviewsOfCard(op.k)
                flash.deleteCard(op.k)
                return@EntityApplier Outcome.APPLIED
            }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val deckId = d.str("deck") ?: return@EntityApplier Outcome.SKIPPED
            if (flash.deck(deckId) == null) return@EntityApplier if (raw.deletedHere("deck", deckId)) Outcome.SKIPPED else Outcome.DEFERRED
            val existing = flash.card(op.k)
            val lref = d.obj("lesson")?.let { SyncJson.lessonRef(it) }
            val baseObj = d.obj("base")
            val newBaseJson = if (SyncJson.parseBase(baseObj) != null) baseObj.toString() else existing?.schedBaseJson
            val updated = (existing ?: CardEntity(id = op.k, deckId = deckId, front = "", back = "", createdAt = d.long("created") ?: 0)).copy(
                deckId = deckId,
                front = d.str("front") ?: "",
                back = d.str("back") ?: "",
                sourceCourseId = lref?.first,
                sourceLessonRel = lref?.second,
                sourceTimestampSec = d.double("ts"),
                schedBaseJson = newBaseJson,
                createdAt = d.long("created") ?: existing?.createdAt ?: 0,
                updatedAt = d.long("updated") ?: 0,
            )
            flash.putCard(updated)
            if (newBaseJson != null && newBaseJson != existing?.schedBaseJson) SyncJson.replayCard(db, op.k)
            Outcome.APPLIED
        },
        "review" to EntityApplier { op ->
            if (op.isDelete) return@EntityApplier Outcome.SKIPPED
            if (flash.review(op.k) != null) return@EntityApplier Outcome.APPLIED
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val cardId = d.str("card") ?: return@EntityApplier Outcome.SKIPPED
            if (flash.card(cardId) == null) return@EntityApplier if (raw.deletedHere("card", cardId)) Outcome.SKIPPED else Outcome.DEFERRED
            flash.putReview(
                ReviewEntity(
                    id = op.k,
                    cardId = cardId,
                    rating = (d.long("rating") ?: 3L).toInt().coerceIn(1, 4),
                    reviewedAt = d.long("at") ?: 0L,
                    stateBefore = d.str("stateBefore") ?: "new",
                    intervalBefore = (d.long("intervalBefore") ?: 0L).toInt(),
                    intervalAfter = (d.long("intervalAfter") ?: 0L).toInt(),
                    easeAfter = d.double("easeAfter") ?: 2.5,
                    stabilityAfter = d.double("stabilityAfter"),
                    difficultyAfter = d.double("difficultyAfter"),
                    durationMs = (d.long("ms") ?: 0L).toInt(),
                ),
            )
            SyncJson.replayCard(db, cardId)
            Outcome.APPLIED
        },
        "study_session" to EntityApplier { op ->
            if (op.isDelete) return@EntityApplier Outcome.SKIPPED
            if (db.sessions().byId(op.k) != null) return@EntityApplier Outcome.APPLIED
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val lref = d.obj("lesson")?.let { SyncJson.lessonRef(it) }
            db.sessions().put(
                StudySessionEntity(
                    id = op.k,
                    courseId = lref?.first,
                    lessonRel = lref?.second,
                    startedAt = d.long("start") ?: 0L,
                    endedAt = d.long("end") ?: 0L,
                    seconds = (d.long("seconds") ?: 0L).toInt().coerceAtLeast(0),
                    source = d.str("source") ?: "video",
                ),
            )
            Outcome.APPLIED
        },
        "pdf_highlight" to EntityApplier { op ->
            if (op.isDelete) { db.pdf().deleteHighlight(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val (course, rel) = SyncJson.lessonRef(d) ?: return@EntityApplier Outcome.SKIPPED
            db.pdf().putHighlight(
                PdfHighlightEntity(op.k, course, rel, d.str("asset"), (d.long("page") ?: 1L).toInt(), d.str("rects") ?: "[]", d.str("text") ?: "", d.str("color") ?: "yellow", d.long("created") ?: 0L),
            )
            Outcome.APPLIED
        },
        "task" to EntityApplier { op ->
            if (op.isDelete) { db.planner().deleteTask(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            db.planner().putTask(
                TaskEntity(op.k, d.str("title") ?: "", d.str("notes") ?: "", d.str("dueDate"), d.str("status") ?: "todo", d.str("planId"), d.str("courseId"), d.str("reminderTime"), d.long("created") ?: 0L, d.long("updated") ?: 0L),
            )
            Outcome.APPLIED
        },
        "notebook" to EntityApplier { op ->
            if (op.isDelete) { db.notebooks().deletePagesOfNotebook(op.k); db.notebooks().deleteNotebookRow(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            db.notebooks().putNotebook(NotebookEntity(op.k, d.str("title") ?: "", d.long("created") ?: 0L, d.long("updated") ?: 0L))
            Outcome.APPLIED
        },
        "notebook_page" to EntityApplier { op ->
            if (op.isDelete) { db.notebooks().deletePage(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            val nbId = d.str("notebook") ?: return@EntityApplier Outcome.SKIPPED
            if (db.notebooks().notebook(nbId) == null) return@EntityApplier Outcome.DEFERRED
            db.notebooks().putPage(NotebookPageEntity(op.k, nbId, d.str("title") ?: "", d.str("content") ?: "", d.str("drawing") ?: "[]", (d.long("position") ?: 0L).toInt(), d.long("created") ?: 0L, d.long("updated") ?: 0L))
            Outcome.APPLIED
        },
        "mindmap" to EntityApplier { op ->
            if (op.isDelete) { db.mindMaps().delete(op.k); return@EntityApplier Outcome.APPLIED }
            val d = op.d ?: return@EntityApplier Outcome.SKIPPED
            db.mindMaps().put(MindMapEntity(op.k, d.str("title") ?: "", d.str("data") ?: "{}", d.long("created") ?: 0L, d.long("updated") ?: 0L))
            Outcome.APPLIED
        },
        "setting" to EntityApplier { op ->
            if (op.k !in SYNC_SAFE_SETTINGS) return@EntityApplier Outcome.SKIPPED
            if (op.isDelete) { db.sync().deleteKv(op.k); return@EntityApplier Outcome.APPLIED }
            val v = op.d?.str("value") ?: return@EntityApplier Outcome.SKIPPED
            db.sync().putKv(KvEntity(op.k, v))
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
