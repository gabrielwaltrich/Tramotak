package io.github.gabrielwaltrich.tramotak.data

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.drive.RemoteFileInfo
import io.github.gabrielwaltrich.tramotak.scanner.AssetKind
import io.github.gabrielwaltrich.tramotak.scanner.LessonKind
import io.github.gabrielwaltrich.tramotak.scanner.Numbering
import io.github.gabrielwaltrich.tramotak.scanner.ScanResult
import io.github.gabrielwaltrich.tramotak.scanner.ScannedAsset
import io.github.gabrielwaltrich.tramotak.scanner.ScannedLesson
import io.github.gabrielwaltrich.tramotak.scanner.ScannedModule
import io.github.gabrielwaltrich.tramotak.scanner.Structure
import io.github.gabrielwaltrich.tramotak.sync.DeviceState
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Issue 009: escritas compostas são atômicas e a exclusão de curso segue a política do desktop (não propaga). */
@RunWith(RobolectricTestRunner::class)
class RepositoryTransactionTest {
    private lateinit var db: AppDatabase
    private lateinit var repo: Repository
    private val id = "gdrive:abc12"

    private fun scan(vararg lessons: String) = ScanResult(
        Structure.MODULES,
        emptyList(),
        listOf(ScannedModule("Intro", "Mod", lessons.map { ScannedLesson(it, "Mod/$it.mp4", LessonKind.VIDEO, 1, 1, listOf(ScannedAsset(AssetKind.SUBTITLE, "Mod/$it.srt", "pt"))) }, emptyList())),
    )
    private fun remote(vararg lessons: String) = lessons.flatMap { listOf("Mod/$it.mp4" to RemoteFileInfo("f-$it", 10, "v"), "Mod/$it.srt" to RemoteFileInfo("s-$it", 5, "v")) }.toMap()

    @Before fun setUp() = runBlocking {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()
        val state = DeviceState.load(db) { 1_763_500_000_000L }
        repo = Repository(db, SyncRecorder(db.sync(), state.clock)) { 1_763_500_000L }
        repo.store(id, "Curso", Structure.AUTO, Numbering.DOT, scan("a"), remote("a"))
    }

    @After fun tearDown() { db.close() }

    private fun failOnInsert(table: String) =
        db.openHelper.writableDatabase.execSQL("CREATE TRIGGER boom BEFORE INSERT ON $table BEGIN SELECT RAISE(ABORT, 'boom'); END")

    @Test fun storeQueFalhaNoMeioDeixaOCursoAnteriorIntacto() = runBlocking {
        failOnInsert("assets")
        try {
            repo.store(id, "Novo título", Structure.AUTO, Numbering.DOT, scan("b", "c"), remote("b", "c"))
            fail("era esperada uma falha")
        } catch (_: Exception) {
        }
        assertEquals("Curso", repo.course(id)?.title)
        assertEquals(listOf("Mod/a.mp4"), repo.lessons(id).map { it.relPath })
        assertEquals(1, repo.modules(id).size)
        assertEquals(listOf("pt"), repo.assets(id, "Mod/a.mp4").map { it.lang })
    }

    @Test fun anotacaoSemOperacaoNaoFicaGravada() = runBlocking {
        failOnInsert("sync_log")
        try {
            repo.addNote(id, "Mod/a.mp4", null, "x")
            fail("era esperada uma falha")
        } catch (_: Exception) {
        }
        assertTrue(repo.allNotesNow().isEmpty())
        assertTrue(db.sync().pending(10).isEmpty())
    }

    @Test fun progressoSemOperacaoNaoFicaGravado() = runBlocking {
        failOnInsert("sync_log")
        try {
            repo.saveProgress(id, "Mod/a.mp4", 10.0, 100.0)
            fail("era esperada uma falha")
        } catch (_: Exception) {
        }
        assertEquals(null, repo.progress(id, "Mod/a.mp4"))
    }

    @Test fun excluirCursoNaoPropagaExclusaoDeAnotacoesPorPadrao() = runBlocking {
        repo.addNote(id, "Mod/a.mp4", null, "minha")
        repo.saveProgress(id, "Mod/a.mp4", 10.0, 100.0)
        repo.deleteCourse(id)
        assertEquals(null, repo.course(id))
        assertTrue(repo.allNotesNow().isEmpty())
        assertEquals(null, repo.progress(id, "Mod/a.mp4"))
        assertTrue("nenhum del no log", db.sync().pending(10).none { it.op == "del" })
    }

    @Test fun excluirCursoPodePropagarSeOUsuarioPedir() = runBlocking {
        val n = repo.addNote(id, "Mod/a.mp4", null, "minha")
        repo.deleteCourse(id, alsoOnOtherDevices = true)
        assertEquals(listOf(n.syncId), db.sync().pending(10).filter { it.op == "del" }.map { it.k })
    }

    private suspend fun Repository.allNotesNow() = db.openHelper.readableDatabase.query("SELECT syncId FROM notes").use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toList() }
}
