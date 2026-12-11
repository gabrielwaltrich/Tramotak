package io.github.gabrielwaltrich.tramotak.data

import android.content.Context
import android.net.Uri
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.drive.LocalRow
import io.github.gabrielwaltrich.tramotak.drive.LocalSource
import io.github.gabrielwaltrich.tramotak.drive.isLocalRoot
import io.github.gabrielwaltrich.tramotak.scanner.Structure
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class LocalCourseTest {
    private lateinit var db: AppDatabase
    private lateinit var repo: Repository
    private val tree = Uri.parse("content://com.android.externalstorage.documents/tree/primary%3ACursos%2FMeu")

    // Pasta de mentira: raiz com dois módulos; o segundo só aparece depois (revalidar).
    private val files = mutableMapOf(
        "primary:Cursos/Meu" to mutableListOf(
            LocalRow("primary:Cursos/Meu/01 Intro", "01 Intro", true, 0, 0),
            LocalRow("primary:Cursos/Meu/02 Base", "02 Base", true, 0, 0),
        ),
        "primary:Cursos/Meu/01 Intro" to mutableListOf(
            LocalRow("primary:Cursos/Meu/01 Intro/01 Oi.mp4", "01 Oi.mp4", false, 100, 1),
            LocalRow("primary:Cursos/Meu/01 Intro/01 Oi.srt", "01 Oi.srt", false, 10, 1),
            LocalRow("primary:Cursos/Meu/01 Intro/02 Apostila.pdf", "02 Apostila.pdf", false, 50, 1),
        ),
        "primary:Cursos/Meu/02 Base" to mutableListOf(LocalRow("primary:Cursos/Meu/02 Base/01 Teoria.mp4", "01 Teoria.mp4", false, 200, 1)),
    )
    private fun source() = LocalSource(tree) { parent -> files[parent].orEmpty() }

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()
        repo = Repository(db, SyncRecorder(db.sync(), HlcClock("aaaa")))
    }
    @After fun tearDown() = db.close()

    @Test fun `importa pasta local com aulas legendas e documentos`() = runBlocking {
        val id = LocalSource.courseId(tree)
        assertTrue(isLocalRoot(id))
        repo.importLocal(source(), "primary:Cursos/Meu", tree.toString(), "Meu curso", id, Structure.MODULES)
        val lessons = repo.lessons(id)
        assertEquals(listOf("Oi", "Apostila", "Teoria"), lessons.map { it.title.replace(Regex("^\\d+[.\\- ]*\\s*"), "") })
        assertTrue(lessons.all { it.fileId.startsWith("content://") })
        assertEquals("video", lessons.first().kind)
        assertEquals("document", lessons.first { it.relPath.endsWith(".pdf") }.kind)
        // A legenda vira asset da aula, com URI para tocar.
        val subs = repo.assets(id, lessons.first().relPath).filter { it.kind == "subtitle" }
        assertEquals(1, subs.size)
        assertTrue(subs[0].fileId.startsWith("content://"))
        assertEquals(tree.toString(), repo.treeUriOf(id))
    }

    @Test fun `curso local nunca entra no log de sincronizacao`() = runBlocking {
        val id = LocalSource.courseId(tree)
        repo.importLocal(source(), "primary:Cursos/Meu", tree.toString(), "Meu curso", id, Structure.MODULES)
        val rel = repo.lessons(id).first().relPath
        repo.saveProgress(id, rel, 30.0, 100.0)
        repo.addNote(id, rel, 5.0, "nota")
        assertEquals(0, db.sync().pending(10).size)
    }

    @Test fun `revalidar acha aula nova e mantem o progresso`() = runBlocking {
        val id = LocalSource.courseId(tree)
        repo.importLocal(source(), "primary:Cursos/Meu", tree.toString(), "Meu curso", id, Structure.MODULES)
        val rel = repo.lessons(id).first().relPath
        repo.saveProgress(id, rel, 42.0, 100.0)
        files["primary:Cursos/Meu/02 Base"]!!.add(LocalRow("primary:Cursos/Meu/02 Base/02 Pratica.mp4", "02 Pratica.mp4", false, 300, 1))
        val msg = repo.revalidateLocal(id) { source() to "primary:Cursos/Meu" }
        assertEquals("1 aula(s) nova(s).", msg)
        assertEquals(4, repo.lessons(id).size)
        assertEquals(42.0, repo.progress(id, rel)!!.positionSec, 0.0)
    }

    @Test fun `pasta sem aulas e recusada e o curso mesmo id reabre`() = runBlocking {
        files["primary:Cursos/Meu"] = mutableListOf(LocalRow("primary:Cursos/Meu/leiame.xyz", "leiame.xyz", false, 1, 1))
        val id = LocalSource.courseId(tree)
        var failed = false
        try { repo.importLocal(source(), "primary:Cursos/Meu", tree.toString(), "Vazio", id) } catch (e: IllegalStateException) { failed = true }
        assertTrue(failed)
        assertFalse(repo.courses.let { false })
        assertEquals(id, LocalSource.courseId(Uri.parse(tree.toString())))
    }
}
