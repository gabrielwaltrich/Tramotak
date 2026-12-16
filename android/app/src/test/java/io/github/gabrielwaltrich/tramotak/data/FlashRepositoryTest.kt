package io.github.gabrielwaltrich.tramotak.data

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FlashRepositoryTest {
    private lateinit var db: AppDatabase
    private lateinit var repo: Repository
    private var clock = 1_700_000_000L

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()
        repo = Repository(db, SyncRecorder(db.sync(), HlcClock("aaaa")), now = { clock })
    }
    @After fun tearDown() = db.close()

    @Test fun `responder grava a revisao e agenda a carta`() = runBlocking {
        val deck = repo.addDeck("Teste")
        repo.addCard(deck.id, "frente", "verso")
        val queue = repo.studyQueue(deck.id)
        assertEquals(1, queue.size)
        val updated = repo.answer(queue[0], deck, 3)
        assertEquals("learning", updated.state)
        assertTrue(updated.due > clock)
        assertEquals(1, db.flash().reviewsSinceNow(0))
        // Já estudada hoje: a nova não volta à fila do dia.
        assertEquals(0, repo.studyQueue(deck.id).size)
    }

    @Test fun `limite de novas por dia vale`() = runBlocking {
        val deck = repo.addDeck("Limite")
        db.flash().putDeck(deck.copy(newPerDay = 2))
        repeat(5) { repo.addCard(deck.id, "f$it", "v$it") }
        assertEquals(2, repo.studyQueue(deck.id).size)
    }

    @Test fun `curso de exemplo nao entra no log de sincronizacao`() = runBlocking {
        val id = repo.createDemoCourse()
        val rel = repo.lessons(id).first().relPath
        repo.saveProgress(id, rel, 12.0, 100.0)
        repo.addNote(id, rel, 5.0, "oi")
        assertEquals(0, db.sync().pending(10).size)
        assertEquals(3, db.flash().cardsOfSnapshot("demo-deck").size)
    }

    @Test fun `curso do Drive continua sincronizando`() = runBlocking {
        val course = DRIVE_ROOT_PREFIX + "abc"
        repo.saveProgress(course, "a.mp4", 1.0, null)
        assertNotEquals(0, db.sync().pending(10).size)
    }

    @Test fun `excluir baralho apaga cartas e revisoes`() = runBlocking {
        val deck = repo.addDeck("X")
        repo.addCard(deck.id, "a", "b")
        repo.answer(repo.studyQueue(deck.id)[0], deck, 3)
        repo.deleteDeck(deck.id)
        assertEquals(0, db.flash().cardsOfSnapshot(deck.id).size)
    }

    @Test fun `opcoes do baralho, edicao de carta e desfazer resposta`() = runBlocking {
        val deck = repo.addDeck("FSRS")
        val updatedDeck = repo.updateDeck(deck.id, name = "FSRS Pro", retention = 0.95, newPerDay = 15, learningStepsMin = listOf(2.0, 15.0), maxIntervalDays = 365)!!
        assertEquals("FSRS Pro", updatedDeck.name)
        assertEquals(0.95, updatedDeck.retention, 0.001)
        assertEquals(listOf(2.0, 15.0), repo.optionsOf(updatedDeck).learningStepsMin)
        assertEquals(365, repo.optionsOf(updatedDeck).maxIntervalDays)

        val card = repo.addCard(deck.id, "Q1", "A1", "gdrive:c1", "01/a.mp4", 42.0)
        val edited = repo.editCard(card.id, "Q1 editada", "A1 editada")!!
        assertEquals("Q1 editada", edited.front)
        assertEquals(42.0, edited.sourceTimestampSec)

        val receipt = repo.answerWithReceipt(edited, updatedDeck, 3, 1500)
        assertEquals(1, db.flash().reviewsSinceNow(0))
        assertEquals("learning", receipt.updatedCard.state)

        repo.undoAnswer(receipt)
        assertEquals(0, db.flash().reviewsSinceNow(0))
        assertEquals("new", db.flash().card(card.id)!!.state)
    }

    @Test fun `excluir curso do Drive estaciona anotacoes em sync_deferred sem gerar del`() = runBlocking {
        val course = DRIVE_ROOT_PREFIX + "park1"
        db.library().putCourse(CourseEntity(course, "Drive", "auto", "dot", 1))
        db.library().putLessons(listOf(LessonEntity(course, "a.mp4", null, "A", "video", 0, "f1", 10, "v1")))
        repo.addNote(course, "a.mp4", 10.0, "nota importante")
        repo.deleteCourse(course, alsoOnOtherDevices = false)
        assertEquals(0, db.study().allNotesSnapshot().size)
        assertTrue(db.sync().deferred().any { it.e == "note" })
        assertTrue(db.sync().pending(20).none { it.op == "del" })
    }
}
