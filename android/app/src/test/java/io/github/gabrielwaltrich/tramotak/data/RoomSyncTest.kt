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
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import io.github.gabrielwaltrich.tramotak.sync.HlcText
import io.github.gabrielwaltrich.tramotak.sync.Peer
import io.github.gabrielwaltrich.tramotak.sync.PeerFile
import io.github.gabrielwaltrich.tramotak.sync.SYNC_PROTOCOL
import io.github.gabrielwaltrich.tramotak.sync.SyncRunner
import io.github.gabrielwaltrich.tramotak.sync.SyncTransport
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Pasta de sincronização em memória, compartilhada pelos "dispositivos" do teste. */
private class MemoryDrive {
    val folders = linkedMapOf<String, Pair<Int, MutableMap<String, String>>>() // deviceId -> (protocolo, arquivos)
    val nicknames = mutableMapOf<String, String>()
    fun transport() = object : SyncTransport {
        override suspend fun announce(self: String, protocol: Int, nickname: String) {
            folders.getOrPut(self) { protocol to mutableMapOf() }
            nicknames[self] = nickname
        }
        override suspend fun peers(self: String) = folders.filterKeys { it != self }.map { (id, f) ->
            Peer(id, nicknames[id].orEmpty(), f.first, f.second.keys.map { PeerFile("$id/$it", it) })
        }
        override suspend fun readLog(file: PeerFile): String {
            val (id, name) = file.id.split("/")
            return folders.getValue(id).second.getValue(name)
        }
        override suspend fun writeLog(self: String, name: String, content: String) {
            folders.getValue(self).second[name] = content
        }
    }
}

@RunWith(RobolectricTestRunner::class)
class RoomSyncTest {
    private lateinit var a: AppDatabase
    private lateinit var b: AppDatabase
    private val drive = MemoryDrive()
    private var wall = 1_763_500_000_000L

    private fun newDb() = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()

    @Before fun setUp() { a = newDb(); b = newDb() }
    @After fun tearDown() { a.close(); b.close() }

    private fun scan() = ScanResult(
        Structure.MODULES,
        emptyList(),
        listOf(ScannedModule("Intro", "Mod", listOf(ScannedLesson("Aula", "Mod/a.mp4", LessonKind.VIDEO, 1, 1, listOf(ScannedAsset(AssetKind.SUBTITLE, "Mod/a.srt", "pt")))), emptyList())),
    )
    private val remote = mapOf("Mod/a.mp4" to RemoteFileInfo("f1", 10, "v"), "Mod/a.srt" to RemoteFileInfo("f2", 5, "v"))

    private suspend fun device(db: AppDatabase, nick: String): Triple<Repository, SyncRunner, DeviceState> {
        val state = DeviceState.load(db) { wall }
        val repo = Repository(db, SyncRecorder(db.sync(), state.clock)) { wall / 1000 }
        repo.store("gdrive:abc12", "Curso", Structure.AUTO, Numbering.DOT, scan(), remote)
        return Triple(repo, SyncRunner(db, state, drive.transport(), nick), state)
    }

    @Test fun cursoImportadoGuardaAulasEAnexos() = runBlocking {
        val (repo, _, _) = device(a, "PC")
        assertEquals(listOf("Mod/a.mp4"), repo.lessons("gdrive:abc12").map { it.relPath })
        assertEquals("f1", repo.lesson("gdrive:abc12", "Mod/a.mp4")?.fileId)
        assertEquals(listOf("pt"), repo.assets("gdrive:abc12", "Mod/a.mp4").map { it.lang })
    }

    @Test fun anotacaoEProgressoChegamAoOutroAparelhoEVoltam() = runBlocking {
        val (repoA, runnerA, _) = device(a, "Celular")
        val (repoB, runnerB, _) = device(b, "PC")

        val note = repoA.addNote("gdrive:abc12", "Mod/a.mp4", 12.5, "primeira")
        repoA.saveProgress("gdrive:abc12", "Mod/a.mp4", 95.0, 600.0)
        assertEquals(2, runnerA.run().pushed)
        assertEquals(2, runnerB.run().pulled)
        assertEquals(listOf("primeira"), repoB.notes("gdrive:abc12", "Mod/a.mp4").first().map { it.body })
        assertEquals(95.0, repoB.progress("gdrive:abc12", "Mod/a.mp4")!!.positionSec, 0.0)

        wall += 60_000
        repoB.editNote(note.syncId, "editada no PC")
        repoB.setCompleted("gdrive:abc12", "Mod/a.mp4", true)
        runnerB.run()
        runnerA.run()
        assertEquals(listOf("editada no PC"), repoA.notes("gdrive:abc12", "Mod/a.mp4").first().map { it.body })
        assertTrue(repoA.progress("gdrive:abc12", "Mod/a.mp4")!!.completedAt != null)

        wall += 60_000
        repoA.deleteNote(note.syncId)
        runnerA.run()
        runnerB.run()
        assertEquals(emptyList<NoteEntity>(), repoB.notes("gdrive:abc12", "Mod/a.mp4").first())
    }

    @Test fun operacaoDeUmCursoQueAindaNaoExisteEsperaEEntraDepois() = runBlocking {
        val (repoA, runnerA, _) = device(a, "PC")
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "esperando")
        runnerA.run()

        val stateB = DeviceState.load(b) { wall }
        val repoB = Repository(b, SyncRecorder(b.sync(), stateB.clock)) { wall / 1000 }
        val runnerB = SyncRunner(b, stateB, drive.transport(), "Celular")
        assertEquals(1, runnerB.run().deferred) // o curso ainda não foi importado aqui
        assertEquals(emptyList<NoteEntity>(), repoB.allNotes().first())

        repoB.store("gdrive:abc12", "Curso", Structure.AUTO, Numbering.DOT, scan(), remote)
        runnerB.retryDeferred()
        assertEquals(listOf("esperando"), repoB.allNotes().first().map { it.body })
    }

    @Test fun dispositivoDeProtocoloMaisNovoEIgnorado() = runBlocking {
        val (_, runnerA, _) = device(a, "PC")
        drive.folders["ffff0000ffff0000ffff0000ffff0000"] = (SYNC_PROTOCOL + 1) to mutableMapOf("log-1.jsonl" to "x")
        drive.nicknames["ffff0000ffff0000ffff0000ffff0000"] = "Futuro"
        assertEquals(listOf("Futuro"), runnerA.run().tooNew)
    }

    @Test fun leLogGeradoPeloDesktopComOMesmoFormato() = runBlocking {
        val (repoA, runnerA, _) = device(a, "Celular")
        val desktopLine = """{"hlc":"1763500009000-0000-aaaa","dev":"aaaa0000aaaa0000aaaa0000aaaa0000","e":"note","k":"11111111111111111111111111111111","op":"put","d":{"lesson":{"c":"gdrive:abc12","r":"Mod/a.mp4"},"ts":3,"body":"do computador","page":null,"asset":null,"created":1,"updated":2}}""" + "\n" +
            """{"hlc":"1763500009001-0000-aaaa","dev":"aaaa0000aaaa0000aaaa0000aaaa0000","e":"lesson_progress","k":"gdrive:abc12|Mod/a.mp4","op":"put","d":{"c":"gdrive:abc12","r":"Mod/a.mp4","pos":30,"dur":600,"done":null,"fav":1,"last":99}}""" + "\n"
        drive.folders["aaaa0000aaaa0000aaaa0000aaaa0000"] = 1 to mutableMapOf("log-1763500009000-0000-aaaa.jsonl" to desktopLine)
        runnerA.run()
        assertEquals(listOf("do computador"), repoA.allNotes().first().map { it.body })
        val p = repoA.progress("gdrive:abc12", "Mod/a.mp4")!!
        assertEquals(30.0, p.positionSec, 0.0)
        assertTrue(p.favorite)
        assertNull(p.completedAt)
    }

    @Test fun relogioDoCelularAdiantaAoVerCarimboDoComputador() = runBlocking {
        val clock = HlcClock("bbbb", null) { 1_763_500_000_000 }
        clock.observe("1763500009000-0005-aaaa")
        assertTrue(HlcText.compare("1763500009000-0005-aaaa", clock.tick()) < 0)
    }
}
