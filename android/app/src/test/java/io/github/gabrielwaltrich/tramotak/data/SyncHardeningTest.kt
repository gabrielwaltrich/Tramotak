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
import io.github.gabrielwaltrich.tramotak.sync.APPLIERS_VERSION
import io.github.gabrielwaltrich.tramotak.sync.DeviceState
import io.github.gabrielwaltrich.tramotak.sync.Peer
import io.github.gabrielwaltrich.tramotak.sync.PeerFile
import io.github.gabrielwaltrich.tramotak.sync.SyncRunner
import io.github.gabrielwaltrich.tramotak.sync.SyncTransport
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Pasta em memória como LISTA de arquivos (o Drive aceita nomes repetidos), com falhas injetáveis. */
private class ListDrive {
    class F(val id: String, val name: String, val content: String)
    val folders = linkedMapOf<String, MutableList<F>>()
    val nicknames = mutableMapOf<String, String>()
    var seq = 0
    var failAfterWrite = false
    var failRead: (PeerFile) -> Boolean = { false }
    fun transport() = object : SyncTransport {
        override suspend fun announce(self: String, protocol: Int, nickname: String) {
            folders.getOrPut(self) { mutableListOf() }
            nicknames[self] = nickname
        }
        override suspend fun peers(self: String) = folders.filterKeys { it != self }.map { (id, files) ->
            Peer(id, nicknames[id].orEmpty(), 1, files.map { PeerFile(it.id, it.name, it.content.length.toLong()) })
        }
        override suspend fun readLog(file: PeerFile): String {
            if (failRead(file)) throw IllegalStateException("403")
            return folders.values.flatten().first { it.id == file.id }.content
        }
        override suspend fun writeLog(self: String, name: String, content: String) {
            folders.getValue(self) += F("f${++seq}", name, content)
            if (failAfterWrite) {
                failAfterWrite = false
                throw IllegalStateException("resposta perdida")
            }
        }
    }
}

@RunWith(RobolectricTestRunner::class)
class SyncHardeningTest {
    private lateinit var a: AppDatabase
    private lateinit var b: AppDatabase
    private val drive = ListDrive()
    private var wall = 1_763_500_000_000L

    private fun newDb() = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()

    @Before fun setUp() { a = newDb(); b = newDb() }
    @After fun tearDown() { a.close(); b.close() }

    private fun scan() = ScanResult(
        Structure.MODULES, emptyList(),
        listOf(ScannedModule("Intro", "Mod", listOf(ScannedLesson("Aula", "Mod/a.mp4", LessonKind.VIDEO, 1, 1, listOf(ScannedAsset(AssetKind.SUBTITLE, "Mod/a.srt", "pt")))), emptyList())),
    )
    private val remote = mapOf("Mod/a.mp4" to RemoteFileInfo("f1", 10, "v"), "Mod/a.srt" to RemoteFileInfo("f2", 5, "v"))

    private suspend fun device(db: AppDatabase, nick: String, withCourse: Boolean = true): Triple<Repository, SyncRunner, DeviceState> {
        val state = DeviceState.load(db) { wall }
        val repo = Repository(db, SyncRecorder(db.sync(), state.clock)) { wall / 1000 }
        if (withCourse) repo.store("gdrive:abc12", "Curso", Structure.AUTO, Numbering.DOT, scan(), remote)
        return Triple(repo, SyncRunner(db, state, drive.transport(), nick, { wall }), state)
    }

    private suspend fun bodies(repo: Repository) = repo.allNotes().first().map { it.body }.sorted()

    @Test fun reenvioDepoisDeRespostaPerdidaNaoPerdeOperacoes() = runBlocking {
        val (repoA, runnerA, stateA) = device(a, "PC")
        val (repoB, runnerB, _) = device(b, "Celular")
        runnerA.run()
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "n1")
        drive.failAfterWrite = true
        runCatching { runnerA.run() }
        wall += 60_000
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "n2")
        runnerA.run()
        val names = drive.folders.getValue(stateA.deviceId).map { it.name }
        assertEquals(names.size, names.toSet().size) // nome único por envio
        runnerB.run()
        assertEquals(listOf("n1", "n2"), bodies(repoB))
    }

    @Test fun arquivoIlegivelNaoBloqueiaEnvioNemOsOutrosArquivos() = runBlocking {
        val (repoA, runnerA, stateA) = device(a, "PC")
        val (repoB, runnerB, _) = device(b, "Celular")
        runnerA.run()
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "bom")
        runnerA.run()
        wall += 60_000
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "ruim")
        runnerA.run()
        repoB.addNote("gdrive:abc12", "Mod/a.mp4", null, "meu")
        val bad = drive.folders.getValue(stateA.deviceId).last()
        drive.failRead = { it.id == bad.id }
        val s = runnerB.run()
        assertEquals(1, s.failed.size)
        assertTrue(s.warnings.joinToString().contains(bad.name))
        assertTrue(s.pushed > 0)
        drive.failRead = { false }
        runnerB.run()
        assertEquals(listOf("bom", "meu", "ruim"), bodies(repoB))
    }

    @Test fun logDeOutroDispositivoOuMalDeclaradoEDescartado() = runBlocking {
        val (repoA, runnerA, _) = device(a, "Celular")
        val owner = "dddd0000dddd0000dddd0000dddd0000"
        fun line(dev: String, k: String) = """{"hlc":"1763500001000-0000-dddd","dev":"$dev","e":"note","k":"${k.repeat(32)}","op":"put","d":{"lesson":{"c":"gdrive:abc12","r":"Mod/a.mp4"},"ts":null,"body":"$k","page":null,"asset":null,"created":1,"updated":1}}""" + "\n"
        drive.folders[owner] = mutableListOf(ListDrive.F("x", "log-1.jsonl", line(owner, "1") + line("e".repeat(32), "2")))
        val s = runnerA.run()
        assertEquals(1, s.rejected)
        assertEquals(listOf("1"), bodies(repoA))
    }

    @Test fun entidadesConhecidasSemApplierFicamAdiadasEFlashcardsAplicam() = runBlocking {
        val (_, runnerA, _) = device(a, "Celular")
        val owner = "dddd0000dddd0000dddd0000dddd0000"
        val ops = listOf(
            """{"hlc":"1763500001000-0000-dddd","dev":"$owner","e":"deck","k":"${"d".repeat(32)}","op":"put","d":{"title":"D"}}""",
            """{"hlc":"1763500001001-0000-dddd","dev":"$owner","e":"card","k":"${"c".repeat(32)}","op":"put","d":{"deck":"${"d".repeat(32)}","front":"f","back":"v"}}""",
            """{"hlc":"1763500001002-0000-dddd","dev":"$owner","e":"review","k":"${"r".repeat(32)}","op":"put","d":{"card":"${"c".repeat(32)}","at":1763500000,"rating":3}}""",
            """{"hlc":"1763500001003-0000-dddd","dev":"$owner","e":"ai_chat","k":"${"a".repeat(32)}","op":"put","d":{"title":"chat"}}""",
        ).joinToString("\n", postfix = "\n")
        drive.folders[owner] = mutableListOf(ListDrive.F("x", "log-1.jsonl", ops))
        val res = runnerA.run()
        assertEquals(3, res.pulled)
        assertEquals(1, res.deferred) // ai_chat fica adiado sem descartar
        assertEquals(1, a.flash().decksSnapshot().size)
        assertEquals(1, a.flash().allCardsSnapshot().size)
        assertEquals(1, RawSync(a).seenIds(owner).size)
    }

    @Test fun aumentarAppliersVersionZeraOsCursores() = runBlocking {
        val (_, runnerA, _) = device(a, "PC")
        val owner = "dddd0000dddd0000dddd0000dddd0000"
        drive.folders[owner] = mutableListOf(ListDrive.F("x", "log-1.jsonl", ""))
        runnerA.run()
        assertEquals(1, RawSync(a).seenIds(owner).size)
        assertEquals(APPLIERS_VERSION.toString(), a.sync().kv("sync.appliersVersion"))
        a.sync().putKv(KvEntity("sync.appliersVersion", (APPLIERS_VERSION - 1).toString())) // versão antiga gravada
        a.openHelper.writableDatabase.execSQL("UPDATE kv SET value = '0' WHERE `key` = 'sync.appliersVersion'")
        // sem rodar de novo, o cursor ainda está lá; ao rodar com a versão antiga, é zerado e relido
        val before = RawSync(a).seenIds(owner)
        assertEquals(1, before.size)
        drive.folders.getValue(owner).add(ListDrive.F("y", "log-2.jsonl", ""))
        runnerA.run()
        assertEquals(setOf("x", "y"), RawSync(a).seenIds(owner))
    }

    @Test fun exclusaoDaCartaLimpaRevisaoAdiadaEAgrupaPorCurso() = runBlocking {
        val (_, runnerA, _) = device(a, "PC")
        val owner = "dddd0000dddd0000dddd0000dddd0000"
        val card = "c".repeat(32)
        val review = """{"hlc":"1763500001000-0000-dddd","dev":"$owner","e":"review","k":"${"r".repeat(32)}","op":"put","d":{"card":"$card","rating":3}}"""
        val note = """{"hlc":"1763500001001-0000-dddd","dev":"$owner","e":"note","k":"${"n".repeat(32)}","op":"put","d":{"lesson":{"c":"gdrive:outro","r":"x.mp4"},"body":"x"}}"""
        drive.folders[owner] = mutableListOf(ListDrive.F("x", "log-1.jsonl", review + "\n" + note + "\n"))
        runnerA.run()
        val raw = RawSync(a)
        assertEquals(listOf<Pair<String?, Int>>("gdrive:outro" to 1, null to 1), raw.waitingByCourse())
        drive.folders.getValue(owner).add(ListDrive.F("y", "log-2.jsonl", """{"hlc":"1763500002000-0000-dddd","dev":"$owner","e":"card","k":"$card","op":"del","d":null}""" + "\n"))
        runnerA.run()
        assertEquals(listOf<Pair<String?, Int>>("gdrive:outro" to 1), raw.waitingByCourse())
        assertEquals(1, raw.discardWaiting("gdrive:outro"))
        assertEquals(0, raw.deferredCount())
    }

    @Test fun sairDaBibliotecaGuardaAnotacoesEElasVoltamAoReimportar() = runBlocking {
        val (repoA, runnerA, _) = device(a, "PC")
        val (_, runnerB, _) = device(b, "Celular")
        repoA.addNote("gdrive:abc12", "Mod/a.mp4", null, "minha")
        repoA.saveProgress("gdrive:abc12", "Mod/a.mp4", 42.0, 600.0)
        runnerA.run()
        // o curso sai deste aparelho: nada vai para o log como exclusão
        assertTrue(RawSync(a).parkCourse("gdrive:abc12") >= 2)
        repoA.deleteCourse("gdrive:abc12")
        assertEquals(emptyList<String>(), bodies(repoA))
        runnerA.run()
        runnerB.run()
        assertEquals(listOf("minha"), bodies(Repository(b, SyncRecorder(b.sync(), DeviceState.load(b) { wall }.clock)) { wall / 1000 }))
        // reimporta e reaplica o que estava guardado
        repoA.store("gdrive:abc12", "Curso", Structure.AUTO, Numbering.DOT, scan(), remote)
        runnerA.retryDeferred()
        assertEquals(listOf("minha"), bodies(repoA))
        assertEquals(42.0, repoA.progress("gdrive:abc12", "Mod/a.mp4")!!.positionSec, 0.0)
        assertNotEquals(0, RawSync(a).waitingByCourse().size + 1)
    }
}
