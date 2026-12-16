package io.github.gabrielwaltrich.tramotak.data

import androidx.room.withTransaction
import io.github.gabrielwaltrich.tramotak.drive.DriveApi
import io.github.gabrielwaltrich.tramotak.drive.DriveSource
import io.github.gabrielwaltrich.tramotak.drive.RemoteFileInfo
import io.github.gabrielwaltrich.tramotak.drive.isLocalRoot
import io.github.gabrielwaltrich.tramotak.drive.readDriveTree
import io.github.gabrielwaltrich.tramotak.scanner.AssetKind
import io.github.gabrielwaltrich.tramotak.scanner.CourseScanner
import io.github.gabrielwaltrich.tramotak.scanner.Numbering
import io.github.gabrielwaltrich.tramotak.scanner.ScanResult
import io.github.gabrielwaltrich.tramotak.scanner.ScannedLesson
import io.github.gabrielwaltrich.tramotak.scanner.ScannedModule
import io.github.gabrielwaltrich.tramotak.scanner.Structure
import io.github.gabrielwaltrich.tramotak.srs.AnkiCodec
import io.github.gabrielwaltrich.tramotak.srs.CardState
import io.github.gabrielwaltrich.tramotak.srs.DeckOptions
import io.github.gabrielwaltrich.tramotak.srs.Fsrs
import io.github.gabrielwaltrich.tramotak.srs.Scheduling
import kotlinx.coroutines.flow.Flow
import java.io.File
import java.util.UUID

const val DRIVE_ROOT_PREFIX = "gdrive:"

data class AnswerReceipt(val previousCard: CardEntity, val updatedCard: CardEntity, val reviewId: String)
data class DeckImportSummary(val deckId: String, val deckTitle: String, val imported: Int, val skipped: Int)

/** Biblioteca de cursos, progresso, anotações, flashcards e demais entidades de estudo. */
class Repository(
    private val db: AppDatabase,
    private val recorder: SyncRecorder,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    private val library get() = db.library()
    private val study get() = db.study()
    private val flash get() = db.flash()
    private val sessions get() = db.sessions()

    val courses: Flow<List<CourseEntity>> get() = library.courses()
    fun lastWatched(): Flow<ProgressEntity?> = study.lastWatched()
    fun progressOf(course: String): Flow<List<ProgressEntity>> = study.progressOfCourse(course)
    fun notes(course: String, lessonRel: String): Flow<List<NoteEntity>> = study.notesOfLesson(course, lessonRel)
    fun allNotes(): Flow<List<NoteEntity>> = study.allNotes()
    fun lessonCounts(): Flow<List<CourseCount>> = library.lessonCounts()
    fun allCompleted(): Flow<List<ProgressEntity>> = study.allCompleted()
    fun pendingSync(): Flow<Int> = db.sync().pendingCount()
    suspend fun course(id: String) = library.course(id)
    suspend fun modules(course: String) = library.modules(course)
    suspend fun lessons(course: String) = library.lessons(course)
    suspend fun lesson(course: String, rel: String) = library.lesson(course, rel)
    suspend fun assets(course: String, rel: String) = library.assets(course, rel)
    suspend fun progress(course: String, rel: String) = study.progress(course, rel)

    /** Importa (ou relê) uma pasta do Drive como curso. Progresso e anotações do mesmo caminho continuam valendo. */
    suspend fun importFromDrive(api: DriveApi, folderId: String, structure: Structure = Structure.AUTO, numbering: Numbering = Numbering.DOT): String {
        val rootId = DRIVE_ROOT_PREFIX + folderId
        val title = library.course(rootId)?.title ?: api.folderName(folderId)
        val tree = readDriveTree(api, folderId)
        val scan = CourseScanner.scan(tree.tree, structure, numbering)
        if (scan.lessons.isEmpty() && scan.modules.isEmpty()) throw IllegalStateException("Nenhuma aula encontrada nesta pasta")
        store(rootId, title, structure, numbering, scan, tree.remote)
        return rootId
    }

    /**
     * Importa uma pasta do aparelho como curso (só neste aparelho: nunca entra no log de sincronização).
     * [source] lê a pasta; a URI da árvore fica guardada para revalidar depois.
     */
    suspend fun importLocal(source: DriveSource, rootDocumentId: String, treeUri: String, title: String, courseId: String, structure: Structure = Structure.AUTO, numbering: Numbering = Numbering.DOT): String {
        val tree = readDriveTree(source, rootDocumentId)
        val scan = CourseScanner.scan(tree.tree, structure, numbering)
        if (scan.lessons.isEmpty() && scan.modules.isEmpty()) throw IllegalStateException("Nenhuma aula encontrada nesta pasta")
        val existingTitle = library.course(courseId)?.title
        store(courseId, existingTitle ?: title, structure, numbering, scan, tree.remote)
        db.sync().putKv(KvEntity("course.tree.$courseId", treeUri))
        return courseId
    }

    suspend fun treeUriOf(courseId: String): String? = db.sync().kv("course.tree.$courseId")

    /**
     * Grava o resultado de um scan. Separado da leitura do Drive para ser testável.
     * Tudo numa única transação: se algo falhar no meio, o curso anterior continua intacto (rollback).
     */
    suspend fun store(rootId: String, title: String, structure: Structure, numbering: Numbering, scan: ScanResult, remote: Map<String, RemoteFileInfo>) {
        db.withTransaction {
            val existing = library.course(rootId)
            val course = CourseEntity(rootId, title, structure.name.lowercase(), numbering.name.lowercase(), existing?.addedAt ?: now(), existing?.lastOpenedAt, existing?.coverPath)
            val lessons = mutableListOf<LessonEntity>()
            val assets = mutableListOf<AssetEntity>()
            val durations = library.lessons(rootId).mapNotNull { l -> l.durationSec?.let { l.relPath to it } }.toMap()
            var position = 0
            fun addLesson(l: ScannedLesson, moduleId: Long?) {
                val file = remote[l.relPath] ?: return
                lessons += LessonEntity(rootId, l.relPath, moduleId, l.title, l.kind.name.lowercase(), position++, file.fileId, file.size, file.version, durations[l.relPath])
                for (a in l.assets) {
                    val af = remote[a.relPath] ?: continue
                    assets += AssetEntity(rootId, a.relPath, l.relPath, if (a.kind == AssetKind.SUBTITLE) "subtitle" else "attachment", a.lang, af.fileId, af.size)
                }
            }
            library.putCourse(course)
            library.clearAssets(rootId)
            library.clearLessons(rootId)
            library.clearModules(rootId)
            scan.lessons.forEach { addLesson(it, null) }
            var modulePosition = 0
            suspend fun addModule(m: ScannedModule, parent: Long?) {
                val id = library.putModule(ModuleEntity(courseId = rootId, parentId = parent, title = m.title, relPath = m.relPath, position = modulePosition++))
                m.lessons.forEach { addLesson(it, id) }
                m.children.forEach { addModule(it, id) }
            }
            scan.modules.forEach { addModule(it, null) }
            library.putLessons(lessons)
            library.putAssets(assets)
        }
    }

    /**
     * Tira o curso deste aparelho (progresso, anotações e biblioteca locais). Mesma política do desktop (issue 002):
     * por padrão estaciona anotações/progresso em `sync_deferred` para voltarem ao reimportar, sem gerar `del`.
     * Com [alsoOnOtherDevices] = true cada anotação vira um `del` a ser enviado aos pares.
     */
    suspend fun deleteCourse(id: String, alsoOnOtherDevices: Boolean = false) {
        db.withTransaction {
            if (alsoOnOtherDevices) {
                study.noteIdsOfCourse(id).forEach { recorder.delete("note", it) }
            } else if (syncs(id)) {
                RawSync(db).parkCourse(id)
            }
            library.deleteCourse(id)
        }
    }

    /** Troca a capa (e devolve o caminho antigo para o chamador apagar o arquivo). Só neste aparelho: não sincroniza. */
    suspend fun setCover(id: String, path: String?): String? {
        val old = library.course(id)?.coverPath
        library.setCoverPath(id, path)
        return old
    }

    suspend fun revalidateLocal(courseId: String, openSource: (String) -> Pair<DriveSource, String>): String {
        require(isLocalRoot(courseId)) { "Curso não é de uma pasta do aparelho" }
        val c = library.course(courseId) ?: throw IllegalStateException("Curso não encontrado")
        val treeUri = treeUriOf(courseId) ?: throw IllegalStateException("A pasta deste curso não está mais registrada. Importe-a de novo.")
        val before = library.lessons(courseId).size
        val (source, rootDoc) = openSource(treeUri)
        val structure = Structure.entries.firstOrNull { it.name.equals(c.structure, true) } ?: Structure.AUTO
        val numbering = Numbering.entries.firstOrNull { it.name.equals(c.numbering, true) } ?: Numbering.DOT
        importLocal(source, rootDoc, treeUri, c.title, courseId, structure, numbering)
        val after = library.lessons(courseId).size
        return when {
            after > before -> "${after - before} aula(s) nova(s)."
            after < before -> "${before - after} aula(s) removida(s) da pasta."
            else -> "Nada mudou."
        }
    }

    suspend fun revalidate(api: DriveApi, courseId: String): String {
        require(courseId.startsWith(DRIVE_ROOT_PREFIX)) { "Só cursos do Drive podem ser revalidados" }
        val c = library.course(courseId) ?: throw IllegalStateException("Curso não encontrado")
        val before = library.lessons(courseId).size
        val structure = Structure.entries.firstOrNull { it.name.equals(c.structure, true) } ?: Structure.AUTO
        val numbering = Numbering.entries.firstOrNull { it.name.equals(c.numbering, true) } ?: Numbering.DOT
        importFromDrive(api, courseId.removePrefix(DRIVE_ROOT_PREFIX), structure, numbering)
        val after = library.lessons(courseId).size
        return when {
            after > before -> "${after - before} aula(s) nova(s)."
            after < before -> "${before - after} aula(s) removida(s) do Drive."
            else -> "Nada mudou."
        }
    }

    suspend fun touchCourse(id: String) = library.touch(id, now())
    suspend fun setDuration(course: String, rel: String, durationSec: Double) = library.setDuration(course, rel, durationSec)

    // ── Progresso (sincroniza) ──────────────────────────────────────────────

    suspend fun saveProgress(course: String, rel: String, positionSec: Double, durationSec: Double?) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(positionSec = positionSec, durationSec = durationSec ?: current.durationSec, lastWatchedAt = now()))
    }

    suspend fun setCompleted(course: String, rel: String, completed: Boolean) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(completedAt = if (completed) now() else null))
    }

    suspend fun setFavorite(course: String, rel: String, favorite: Boolean) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(favorite = favorite))
    }

    private suspend fun save(p: ProgressEntity) = db.withTransaction {
        study.putProgress(p)
        if (syncs(p.courseId)) recorder.put("lesson_progress", SyncJson.progressKey(p.courseId, p.lessonRel), SyncJson.progress(p))
    }

    private fun syncs(courseId: String) = courseId.startsWith(DRIVE_ROOT_PREFIX)

    // ── Anotações (sincronizam) ─────────────────────────────────────────────

    suspend fun addNote(course: String, lessonRel: String, timestampSec: Double?, body: String, page: Int? = null, asset: String? = null): NoteEntity {
        val t = now()
        val note = NoteEntity(newId(), course, lessonRel, timestampSec, body.trim(), page, asset, t, t)
        db.withTransaction {
            study.putNote(note)
            if (syncs(course)) recorder.put("note", note.syncId, SyncJson.note(note))
        }
        return note
    }

    suspend fun editNote(id: String, body: String) {
        val note = study.note(id) ?: return
        val updated = note.copy(body = body.trim(), updatedAt = now())
        db.withTransaction {
            study.putNote(updated)
            if (syncs(note.courseId)) recorder.put("note", id, SyncJson.note(updated))
        }
    }

    suspend fun deleteNote(id: String) {
        db.withTransaction {
            val note = study.note(id)
            study.deleteNote(id)
            if (note != null && syncs(note.courseId)) recorder.delete("note", id)
        }
    }

    // ── Sessões de estudo (P3 + P4) ─────────────────────────────────────────

    fun allSessions(): Flow<List<StudySessionEntity>> = sessions.all()
    fun secondsStudiedSince(since: Long): Flow<Int> = sessions.secondsSince(since)

    suspend fun recordSession(seconds: Int, source: String, courseId: String? = null, lessonRel: String? = null, startedAt: Long? = null): StudySessionEntity? {
        if (seconds <= 0) return null
        val end = now()
        val start = startedAt ?: (end - seconds)
        val entry = StudySessionEntity(newId(), courseId, lessonRel, start, end, seconds, source)
        db.withTransaction {
            sessions.put(entry)
            recorder.put("study_session", entry.id, SyncJson.session(entry))
        }
        return entry
    }

    // ── Curso de demonstração (só neste aparelho) ───────────────────────────

    suspend fun createDemoCourse(): String {
        val id = DEMO_COURSE
        db.withTransaction {
            if (library.course(id) != null) return@withTransaction
            val t = now()
            library.putCourse(CourseEntity(id, "Como usar o Tramotak (exemplo)", "modules", "dot", t))
            val m1 = library.putModule(ModuleEntity(courseId = id, parentId = null, title = "Primeiros passos", relPath = "01 Primeiros passos", position = 0))
            val m2 = library.putModule(ModuleEntity(courseId = id, parentId = null, title = "Estudando", relPath = "02 Estudando", position = 1))
            fun l(pos: Int, mod: Long, rel: String, title: String) = LessonEntity(id, rel, mod, title, "video", pos, "", 0, "", null)
            library.putLessons(listOf(
                l(0, m1, "01 Primeiros passos/01 Bem-vindo.mp4", "Bem-vindo ao Tramotak"),
                l(1, m1, "01 Primeiros passos/02 Importando cursos.mp4", "Importando cursos do Drive"),
                l(2, m2, "02 Estudando/01 Anotações.mp4", "Anotando no ponto do vídeo"),
                l(3, m2, "02 Estudando/02 Flashcards.mp4", "Flashcards e repetição espaçada"),
            ))
            val deck = DeckEntity("demo-deck", "Exemplo: repetição espaçada", createdAt = t, updatedAt = t)
            flash.putDeck(deck)
            listOf(
                "O que o FSRS estima de cada carta?" to "A estabilidade (dias até a chance de lembrar cair a 90%) e a dificuldade (1 a 10).",
                "Quando uma carta volta para revisão?" to "Quando a chance de lembrar cai à retenção desejada do baralho.",
                "O que acontece se você erra uma revisão?" to "A carta entra em reaprendizado, com etapas curtas, e a estabilidade cai.",
            ).forEachIndexed { i, (f, b) -> flash.putCard(CardEntity("demo-card-$i", deck.id, f, b, createdAt = t + i, updatedAt = t + i)) }
        }
        return id
    }

    // ── Flashcards (P2) ─────────────────────────────────────────────────────

    val decks: Flow<List<DeckEntity>> get() = flash.decks()
    fun deckCounts(at: Long = now()): Flow<List<DeckCounts>> = flash.counts(at)
    fun dueTotal(at: Long = now()): Flow<Int> = flash.dueTotal(at)
    fun newTotal(): Flow<Int> = flash.newTotal()
    fun cards(deck: String): Flow<List<CardEntity>> = flash.cardsOf(deck)
    fun reviewsToday(at: Long = now()): Flow<Int> = flash.reviewsSince(Fsrs.startOfLocalDay(at))

    suspend fun addDeck(name: String, description: String = "", courseId: String? = null): DeckEntity {
        val t = now()
        val d = DeckEntity(newId(), name.trim(), createdAt = t, description = description.trim(), courseId = courseId, updatedAt = t)
        db.withTransaction {
            flash.putDeck(d)
            recorder.put("deck", d.id, SyncJson.deck(d))
        }
        return d
    }

    suspend fun updateDeck(
        id: String,
        name: String? = null,
        retention: Double? = null,
        newPerDay: Int? = null,
        reviewsPerDay: Int? = null,
        learningStepsMin: List<Double>? = null,
        relearningStepsMin: List<Double>? = null,
        maxIntervalDays: Int? = null,
    ): DeckEntity? {
        val current = flash.deck(id) ?: return null
        val updated = current.copy(
            name = name?.trim()?.takeIf { it.isNotEmpty() } ?: current.name,
            retention = retention?.coerceIn(0.70, 0.97) ?: current.retention,
            newPerDay = newPerDay?.coerceIn(0, 9999) ?: current.newPerDay,
            reviewsPerDay = reviewsPerDay?.coerceIn(0, 99999) ?: current.reviewsPerDay,
            learningStepsMin = learningStepsMin?.let { AnkiCodec.encodeSteps(it) } ?: current.learningStepsMin,
            relearningStepsMin = relearningStepsMin?.let { AnkiCodec.encodeSteps(it) } ?: current.relearningStepsMin,
            maxIntervalDays = maxIntervalDays?.coerceIn(1, 36500) ?: current.maxIntervalDays,
            updatedAt = now(),
        )
        db.withTransaction {
            flash.putDeck(updated)
            if (updated.id != "demo-deck") recorder.put("deck", updated.id, SyncJson.deck(updated))
        }
        return updated
    }

    suspend fun addCard(
        deckId: String,
        front: String,
        back: String,
        sourceCourseId: String? = null,
        sourceLessonRel: String? = null,
        sourceTimestampSec: Double? = null,
    ): CardEntity {
        val t = now()
        val c = CardEntity(
            id = newId(),
            deckId = deckId,
            front = front.trim(),
            back = back.trim(),
            createdAt = t,
            sourceCourseId = sourceCourseId,
            sourceLessonRel = sourceLessonRel,
            sourceTimestampSec = sourceTimestampSec,
            updatedAt = t,
        )
        db.withTransaction {
            flash.putCard(c)
            if (deckId != "demo-deck") recorder.put("card", c.id, SyncJson.card(c))
        }
        return c
    }

    suspend fun editCard(id: String, front: String, back: String): CardEntity? {
        val current = flash.card(id) ?: return null
        val updated = current.copy(front = front.trim(), back = back.trim(), updatedAt = now())
        db.withTransaction {
            flash.putCard(updated)
            if (updated.deckId != "demo-deck") recorder.put("card", updated.id, SyncJson.card(updated))
        }
        return updated
    }

    suspend fun deleteCard(id: String) = db.withTransaction {
        val cur = flash.card(id)
        flash.deleteReviewsOfCard(id)
        flash.deleteCard(id)
        if (cur != null && cur.deckId != "demo-deck") recorder.delete("card", id)
    }

    suspend fun deleteDeck(id: String) = db.withTransaction {
        flash.cardsOfSnapshot(id).forEach { flash.deleteReviewsOfCard(it.id) }
        flash.deleteCardsOfDeck(id)
        flash.deleteDeckRow(id)
        if (id != "demo-deck") recorder.delete("deck", id)
    }

    /** Fila de estudo de hoje: vencidas primeiro, depois novas, respeitando os limites diários do baralho. */
    suspend fun studyQueue(deckId: String): List<CardEntity> {
        val deck = flash.deck(deckId) ?: return emptyList()
        val t = now()
        val since = Fsrs.startOfLocalDay(t)
        val reviewLeft = (deck.reviewsPerDay - flash.reviewedSince(deckId, since)).coerceAtLeast(0)
        val newLeft = (deck.newPerDay - flash.newStudiedSince(deckId, since)).coerceAtLeast(0)
        return flash.dueCards(deckId, t, reviewLeft) + flash.newCards(deckId, newLeft)
    }

    fun optionsOf(deck: DeckEntity) = DeckOptions(
        desiredRetention = deck.retention.coerceIn(0.70, 0.97),
        newPerDay = deck.newPerDay.coerceIn(0, 9999),
        reviewsPerDay = deck.reviewsPerDay.coerceIn(0, 99999),
        learningStepsMin = AnkiCodec.parseSteps(deck.learningStepsMin) ?: listOf(1.0, 10.0),
        relearningStepsMin = AnkiCodec.parseSteps(deck.relearningStepsMin) ?: listOf(10.0),
        maxIntervalDays = deck.maxIntervalDays.coerceIn(1, 36500),
    )

    fun schedulingOf(c: CardEntity) = Scheduling(
        CardState.of(c.state), c.step, c.intervalDays, c.due, c.reps, c.lapses, c.lastReviewAt, c.stability, c.difficulty,
    )

    /** Registra a resposta (1 a 4): grava revisão + agendamento na mesma transação. */
    suspend fun answer(card: CardEntity, deck: DeckEntity, rating: Int, durationMs: Int = 0): CardEntity =
        answerWithReceipt(card, deck, rating, durationMs).updatedCard

    /** Registra a resposta e devolve o recibo para permitir desfazer atomicamente. */
    suspend fun answerWithReceipt(card: CardEntity, deck: DeckEntity, rating: Int, durationMs: Int = 0): AnswerReceipt {
        val t = now()
        val next = Fsrs.schedule(schedulingOf(card), rating, t, optionsOf(deck))
        val updated = card.copy(
            state = next.state.wire,
            step = next.step,
            intervalDays = next.intervalDays,
            due = next.due,
            reps = next.reps,
            lapses = next.lapses,
            lastReviewAt = next.lastReviewAt,
            stability = next.stability,
            difficulty = next.difficulty,
            updatedAt = t,
        )
        val reviewId = newId()
        val rev = ReviewEntity(
            id = reviewId,
            cardId = card.id,
            rating = rating,
            reviewedAt = t,
            stateBefore = card.state,
            intervalBefore = card.intervalDays,
            intervalAfter = next.intervalDays,
            easeAfter = 2.5,
            stabilityAfter = next.stability,
            difficultyAfter = next.difficulty,
            durationMs = durationMs.coerceIn(0, 60_000),
        )
        db.withTransaction {
            flash.putReview(rev)
            flash.putCard(updated)
            if (deck.id != "demo-deck") recorder.put("review", reviewId, SyncJson.review(rev))
        }
        return AnswerReceipt(previousCard = card, updatedCard = updated, reviewId = reviewId)
    }

    /** Desfaz a última resposta: restaura a carta e apaga o registro de revisão na mesma transação. */
    suspend fun undoAnswer(receipt: AnswerReceipt) = db.withTransaction {
        flash.deleteReview(receipt.reviewId)
        flash.putCard(receipt.previousCard)
    }

    /** Importa um baralho já lido (`.apkg` ou `.txt`/`.tsv`), pulando cartas duplicadas. */
    suspend fun importParsedDeck(parsed: AnkiCodec.ParsedDeck): DeckImportSummary {
        if (parsed.cards.isEmpty()) throw IllegalArgumentException("Nenhuma carta encontrada no arquivo.")
        var deckId = ""
        var imported = 0
        var skipped = 0
        db.withTransaction {
            val t = now()
            val deck = DeckEntity(newId(), parsed.title.trim().ifEmpty { "Baralho importado" }, createdAt = t, updatedAt = t)
            deckId = deck.id
            flash.putDeck(deck)
            val seen = mutableSetOf<String>()
            parsed.cards.forEachIndexed { idx, c ->
                val key = "${c.front}\u0000${c.back}"
                if (!seen.add(key)) {
                    skipped++
                } else {
                    flash.putCard(CardEntity(newId(), deck.id, c.front, c.back, createdAt = t + idx, updatedAt = t + idx))
                    imported++
                }
            }
        }
        return DeckImportSummary(deckId, parsed.title, imported, skipped)
    }

    suspend fun exportDeckApkg(deckId: String, cacheDir: File, deviceId: String, includeSchedule: Boolean = true): ByteArray {
        val deck = flash.deck(deckId) ?: throw IllegalStateException("Baralho não encontrado")
        val cards = flash.cardsOfSnapshot(deckId)
        val reviews = flash.reviewsOfDeck(deckId)
        return AnkiCodec.buildApkg(deck, cards, reviews, cacheDir, deviceId, includeSchedule, now()) { cardSourceLabel(it) }
    }

    suspend fun exportDeckText(deckId: String): String {
        val deck = flash.deck(deckId) ?: throw IllegalStateException("Baralho não encontrado")
        val cards = flash.cardsOfSnapshot(deckId)
        return AnkiCodec.buildText(deck, cards) { cardSourceLabel(it) }
    }

    private fun cardSourceLabel(c: CardEntity): String {
        val rel = c.sourceLessonRel ?: return ""
        val title = rel.substringAfterLast('/').substringBeforeLast('.')
        val ts = c.sourceTimestampSec?.let {
            val s = it.toInt().coerceAtLeast(0)
            " · %d:%02d".format(s / 60, s % 60)
        } ?: ""
        return title + ts
    }

    companion object {
        fun newId(): String = UUID.randomUUID().toString().replace("-", "")
    }
}

const val DEMO_COURSE = "local:demo"
