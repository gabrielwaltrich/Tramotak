package io.github.gabrielwaltrich.tramotak.search

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.MindMapEntity
import io.github.gabrielwaltrich.tramotak.data.NotebookEntity
import io.github.gabrielwaltrich.tramotak.data.NotebookPageEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class GlobalSearchTest {
    @Test fun `busca sem acentos encontra cursos, aulas, notas, cartas, cadernos e mapas`() = runBlocking {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val db = Room.inMemoryDatabaseBuilder(ctx, AppDatabase::class.java).allowMainThreadQueries().build()
        val repo = Repository(db, SyncRecorder(db.sync(), HlcClock("aaaa")))
        db.library().putCourse(CourseEntity("local:c1", "Computação em Nuvem", "auto", "dot", 1))
        db.library().putLessons(listOf(LessonEntity("local:c1", "01.mp4", null, "Introdução à Nuvem", "video", 0, "f1", 10, "v1")))
        repo.addNote("local:c1", "01.mp4", 12.0, "Revisar computacao distribuida")
        val deck = repo.addDeck("Cloud")
        repo.addCard(deck.id, "O que é computação elástica?", "Escalabilidade automática")
        db.notebooks().putNotebook(NotebookEntity("n1", "Anotações", 1, 1))
        db.notebooks().putPage(NotebookPageEntity("p1", "n1", "Computação", "Resumo", "[]", 0, 1, 1))
        db.mindMaps().put(MindMapEntity("m1", "Mapa Computação", "{}", 1, 1))

        val hits = GlobalSearch.search(db, "computacao")
        val kinds = hits.map { it.kind }.toSet()
        assertTrue("Curso" in kinds)
        assertTrue("Anotação" in kinds)
        assertTrue("Flashcard" in kinds)
        assertTrue("Caderno" in kinds)
        assertTrue("Mapa mental" in kinds)
        db.close()
    }
}
