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
}
