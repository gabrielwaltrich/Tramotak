package io.github.gabrielwaltrich.tramotak.data

import io.github.gabrielwaltrich.tramotak.srs.AnkiCodec
import io.github.gabrielwaltrich.tramotak.srs.CardState
import io.github.gabrielwaltrich.tramotak.srs.DeckOptions
import io.github.gabrielwaltrich.tramotak.srs.Fsrs
import io.github.gabrielwaltrich.tramotak.srs.Scheduling
import io.github.gabrielwaltrich.tramotak.sync.double
import io.github.gabrielwaltrich.tramotak.sync.long
import io.github.gabrielwaltrich.tramotak.sync.obj
import io.github.gabrielwaltrich.tramotak.sync.str
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Formato das linhas no log, igual ao do desktop (src/main/db/syncTriggers.ts e docs/SYNC.md §5). */
object SyncJson {
    private val json = Json { ignoreUnknownKeys = true }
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

    fun deck(d: DeckEntity): JsonObject {
        val opts = JsonObject(
            mapOf(
                "desiredRetention" to JsonPrimitive(d.retention),
                "newPerDay" to JsonPrimitive(d.newPerDay),
                "reviewsPerDay" to JsonPrimitive(d.reviewsPerDay),
                "learningStepsMin" to JsonArray((AnkiCodec.parseSteps(d.learningStepsMin) ?: listOf(1.0, 10.0)).map(::JsonPrimitive)),
                "relearningStepsMin" to JsonArray((AnkiCodec.parseSteps(d.relearningStepsMin) ?: listOf(10.0)).map(::JsonPrimitive)),
                "maxIntervalDays" to JsonPrimitive(d.maxIntervalDays),
            ),
        )
        return JsonObject(
            mapOf(
                "title" to JsonPrimitive(d.name),
                "description" to JsonPrimitive(d.description),
                "course" to text(d.courseId?.takeIf { it.startsWith(DRIVE_ROOT_PREFIX) }),
                "options" to JsonPrimitive(opts.toString()),
                "created" to JsonPrimitive(d.createdAt),
                "updated" to JsonPrimitive(d.updatedAt),
            ),
        )
    }

    fun card(c: CardEntity): JsonObject {
        val lessonRef = if (c.sourceCourseId?.startsWith(DRIVE_ROOT_PREFIX) == true && c.sourceLessonRel != null) {
            JsonObject(mapOf("c" to JsonPrimitive(c.sourceCourseId), "r" to JsonPrimitive(c.sourceLessonRel)))
        } else JsonNull
        val baseEl = c.schedBaseJson?.let { runCatching { json.parseToJsonElement(it) }.getOrNull() } ?: JsonNull
        return JsonObject(
            mapOf(
                "deck" to JsonPrimitive(c.deckId),
                "front" to JsonPrimitive(c.front),
                "back" to JsonPrimitive(c.back),
                "lesson" to lessonRef,
                "ts" to num(c.sourceTimestampSec),
                "created" to JsonPrimitive(c.createdAt),
                "updated" to JsonPrimitive(c.updatedAt),
                "base" to baseEl,
            ),
        )
    }

    fun review(r: ReviewEntity): JsonObject = JsonObject(
        mapOf(
            "card" to JsonPrimitive(r.cardId),
            "at" to JsonPrimitive(r.reviewedAt),
            "rating" to JsonPrimitive(r.rating),
            "stateBefore" to JsonPrimitive(r.stateBefore),
            "intervalBefore" to JsonPrimitive(r.intervalBefore),
            "intervalAfter" to JsonPrimitive(r.intervalAfter),
            "easeAfter" to JsonPrimitive(r.easeAfter),
            "stabilityAfter" to num(r.stabilityAfter),
            "difficultyAfter" to num(r.difficultyAfter),
            "ms" to JsonPrimitive(r.durationMs),
        ),
    )

    fun session(s: StudySessionEntity): JsonObject {
        val lessonRef = if (s.courseId?.startsWith(DRIVE_ROOT_PREFIX) == true && s.lessonRel != null) {
            JsonObject(mapOf("c" to JsonPrimitive(s.courseId), "r" to JsonPrimitive(s.lessonRel)))
        } else JsonNull
        return JsonObject(
            mapOf(
                "lesson" to lessonRef,
                "start" to JsonPrimitive(s.startedAt),
                "end" to JsonPrimitive(s.endedAt),
                "seconds" to JsonPrimitive(s.seconds),
                "source" to JsonPrimitive(s.source),
            ),
        )
    }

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

    fun parseDeckOptions(raw: String?): DeckOptions {
        if (raw.isNullOrBlank() || raw.length > 4096) return DeckOptions()
        return runCatching {
            val o = json.parseToJsonElement(raw).jsonObject
            val ret = o["desiredRetention"]?.jsonPrimitive?.doubleOrNull?.coerceIn(0.70, 0.97) ?: 0.9
            val newD = o["newPerDay"]?.jsonPrimitive?.intOrNull?.coerceIn(0, 9999) ?: 20
            val revD = o["reviewsPerDay"]?.jsonPrimitive?.intOrNull?.coerceIn(0, 99999) ?: 200
            val maxI = o["maxIntervalDays"]?.jsonPrimitive?.intOrNull?.coerceIn(1, 36500) ?: 36500
            fun steps(k: String, fb: List<Double>): List<Double> {
                val arr = o[k] as? JsonArray ?: return fb
                return arr.mapNotNull { it.jsonPrimitive.doubleOrNull }.filter { it > 0 }.take(10).map { it.coerceAtMost(1440.0) }
            }
            DeckOptions(ret, newD, revD, steps("learningStepsMin", listOf(1.0, 10.0)), steps("relearningStepsMin", listOf(10.0)), maxI)
        }.getOrDefault(DeckOptions())
    }

    fun toDeck(id: String, d: JsonObject): DeckEntity {
        val opts = parseDeckOptions(d.str("options"))
        return DeckEntity(
            id = id,
            name = d.str("title") ?: "",
            retention = opts.desiredRetention,
            newPerDay = opts.newPerDay,
            reviewsPerDay = opts.reviewsPerDay,
            createdAt = d.long("created") ?: 0,
            description = d.str("description") ?: "",
            courseId = d.str("course"),
            learningStepsMin = AnkiCodec.encodeSteps(opts.learningStepsMin),
            relearningStepsMin = AnkiCodec.encodeSteps(opts.relearningStepsMin),
            maxIntervalDays = opts.maxIntervalDays,
            updatedAt = d.long("updated") ?: 0,
        )
    }

    data class SchedBase(val scheduling: Scheduling, val at: Long)

    fun parseBase(raw: JsonObject?): SchedBase? {
        if (raw == null) return null
        val state = CardState.of(raw.str("state") ?: "new")
        val at = raw.long("at") ?: return null
        return SchedBase(
            Scheduling(
                state = state,
                step = (raw.long("step") ?: 0L).toInt(),
                intervalDays = (raw.long("interval") ?: 0L).toInt(),
                due = raw.long("due") ?: 0L,
                reps = (raw.long("reps") ?: 0L).toInt(),
                lapses = (raw.long("lapses") ?: 0L).toInt(),
                lastReviewAt = raw.long("last"),
                stability = raw.double("stability"),
                difficulty = raw.double("difficulty"),
            ),
            at = at,
        )
    }

    fun parseBaseJson(raw: String?): SchedBase? =
        raw?.let { runCatching { parseBase(json.parseToJsonElement(it).jsonObject) }.getOrNull() }

    /**
     * Refaz o agendamento FSRS da carta de forma determinística (igual a `replayCard` em `src/main/sync/apply.ts`):
     * parte de `schedBaseJson` (se houver) ou de carta nova e repete todas as revisões com `reviewedAt > base.at`.
     */
    suspend fun replayCard(db: AppDatabase, cardId: String) {
        val card = db.flash().card(cardId) ?: return
        val deck = db.flash().deck(card.deckId)
        val options = if (deck != null) DeckOptions(
            desiredRetention = deck.retention.coerceIn(0.70, 0.97),
            newPerDay = deck.newPerDay,
            reviewsPerDay = deck.reviewsPerDay,
            learningStepsMin = AnkiCodec.parseSteps(deck.learningStepsMin) ?: listOf(1.0, 10.0),
            relearningStepsMin = AnkiCodec.parseSteps(deck.relearningStepsMin) ?: listOf(10.0),
            maxIntervalDays = deck.maxIntervalDays.coerceIn(1, 36500),
        ) else DeckOptions()
        val base = parseBaseJson(card.schedBaseJson)
        val after = base?.at ?: Long.MIN_VALUE
        val reviews = db.flash().reviewsOfCard(cardId).filter { it.reviewedAt > after }.sortedWith(compareBy({ it.reviewedAt }, { it.id }))
        var state = base?.scheduling ?: Scheduling()
        for (r in reviews) {
            state = Fsrs.schedule(state, r.rating.coerceIn(1, 4), r.reviewedAt, options, random = { 0.5 })
        }
        db.flash().putCard(
            card.copy(
                state = state.state.wire,
                step = state.step,
                intervalDays = state.intervalDays,
                due = state.due,
                reps = state.reps,
                lapses = state.lapses,
                lastReviewAt = state.lastReviewAt,
                stability = state.stability,
                difficulty = state.difficulty,
            ),
        )
    }

    fun lessonRef(d: JsonObject): Pair<String, String>? {
        val ref = d.obj("lesson") ?: d
        val c = ref.str("c") ?: return null
        val r = ref.str("r") ?: return null
        return c to r
    }
}
