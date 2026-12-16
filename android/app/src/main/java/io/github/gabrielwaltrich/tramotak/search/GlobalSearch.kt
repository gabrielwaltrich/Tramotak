package io.github.gabrielwaltrich.tramotak.search

import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.ui.Detail
import java.text.Normalizer

data class SearchHit(val kind: String, val title: String, val subtitle: String, val detail: Detail)

/** Busca global sem acentos em todas as entidades do app (equivalente ao Ctrl+K do desktop). */
object GlobalSearch {
    fun normalize(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()

    fun matches(query: String, vararg fields: String): Boolean {
        val words = normalize(query).split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return false
        val hay = normalize(fields.joinToString(" "))
        return words.all { it in hay }
    }

    suspend fun search(db: AppDatabase, query: String, limit: Int = 80): List<SearchHit> {
        if (query.isBlank()) return emptyList()
        val out = mutableListOf<SearchHit>()

        for (c in db.library().allCoursesSnapshot()) {
            if (matches(query, c.title)) out += SearchHit("Curso", c.title, "Curso", Detail.Course(c.rootId))
        }
        val courseNames = db.library().allCoursesSnapshot().associate { it.rootId to it.title }
        for (l in db.library().allLessonsSnapshot()) {
            if (matches(query, l.title, l.relPath)) {
                out += SearchHit("Aula", l.title, courseNames[l.courseId] ?: l.courseId, Detail.Lesson(l.courseId, l.relPath))
            }
        }
        for (n in db.study().allNotesSnapshot()) {
            if (matches(query, n.body, n.lessonRel)) {
                out += SearchHit("Anotação", n.body.take(90), n.lessonRel.substringAfterLast('/'), Detail.Lesson(n.courseId, n.lessonRel, n.timestampSec))
            }
        }
        val deckNames = db.flash().decksSnapshot().associate { it.id to it.name }
        for (c in db.flash().allCardsSnapshot()) {
            if (matches(query, c.front, c.back)) {
                out += SearchHit("Flashcard", c.front.take(90), deckNames[c.deckId] ?: "Baralho", Detail.Deck(c.deckId))
            }
        }
        val bankNames = db.questions().banksSnapshot().associate { it.id to it.title }
        for (q in db.questions().allQuestionsSnapshot()) {
            if (matches(query, q.statement, q.topic, q.explanation)) {
                out += SearchHit("Questão", q.statement.take(90), bankNames[q.bankId] ?: "Questões", Detail.QuestionBank(q.bankId))
            }
        }
        val nbNames = db.notebooks().notebooksSnapshot().associate { it.id to it.title }
        for (p in db.notebooks().allPagesSnapshot()) {
            if (matches(query, p.title, p.contentMd)) {
                out += SearchHit("Caderno", p.title, nbNames[p.notebookId] ?: "Caderno", Detail.NotebookPage(p.id))
            }
        }
        for (m in db.mindMaps().snapshot()) {
            if (matches(query, m.title, m.dataJson)) {
                out += SearchHit("Mapa mental", m.title, "Mapa mental", Detail.MindMap(m.id))
            }
        }
        return out.take(limit)
    }
}
