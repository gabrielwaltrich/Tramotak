package io.github.gabrielwaltrich.tramotak.sync

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.NoteEntity
import io.github.gabrielwaltrich.tramotak.data.SyncJson
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Issue 018: `SyncRunner` ponta a ponta com transporte que falha. Só testes: o comportamento do runner não muda aqui. */
@RunWith(RobolectricTestRunner::class)
class SyncRunnerFailureTest {
    private lateinit var db: AppDatabase

    @Before fun setUp() { db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build() }
    @After fun tearDown() { db.close() }

    private class Flaky(var failWrite: Boolean = false, val files: MutableMap<String, String> = mutableMapOf()) : SyncTransport {
        override suspend fun peers(self: String) = emptyList<Peer>()
        override suspend fun readLog(file: PeerFile) = ""
        override suspend fun writeLog(self: String, name: String, content: String) {
            if (failWrite) throw java.io.IOException("sem rede")
            files[name] = content
        }
        override suspend fun announce(self: String, protocol: Int, nickname: String) {}
    }

    @Test fun envioQueFalhaMantemAsOperacoesPendentesEAProximaRodadaEnvia() = runBlocking {
        val state = DeviceState.load(db) { 1_763_500_000_000L }
        SyncRecorder(db.sync(), state.clock).put("note", "n1", SyncJson.note(NoteEntity("n1", "gdrive:abc12", "a.mp4", null, "x", null, null, 1, 1)))
        val transport = Flaky(failWrite = true)
        val runner = SyncRunner(db, state, transport, "Celular")
        try {
            runner.run()
            fail("era esperada a falha de rede")
        } catch (_: java.io.IOException) {
        }
        assertEquals(1, db.sync().pending(10).size) // nada foi marcado como enviado

        transport.failWrite = false
        assertEquals(1, runner.run().pushed)
        assertEquals(0, db.sync().pending(10).size)
        assertEquals(1, transport.files.size)
        assertEquals(0, runner.run().pushed) // idempotente: nada novo, nenhum arquivo novo
        assertEquals(1, transport.files.size)
    }
}
