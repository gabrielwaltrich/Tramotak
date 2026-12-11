package io.github.gabrielwaltrich.tramotak.background

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.NoteEntity
import io.github.gabrielwaltrich.tramotak.data.SyncJson
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import io.github.gabrielwaltrich.tramotak.sync.DeviceState
import io.github.gabrielwaltrich.tramotak.sync.Peer
import io.github.gabrielwaltrich.tramotak.sync.PeerFile
import io.github.gabrielwaltrich.tramotak.sync.SyncRunner
import io.github.gabrielwaltrich.tramotak.sync.SyncTransport
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SyncGateTest {
    @Test fun duasExecucoesConcorrentesGravamUmSoArquivo() = runBlocking {
        val db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), AppDatabase::class.java).allowMainThreadQueries().build()
        val state = DeviceState.load(db) { 1_763_500_000_000L }
        SyncRecorder(db.sync(), state.clock).put("note", "n1", SyncJson.note(NoteEntity("n1", "gdrive:abc12", "a.mp4", null, "x", null, null, 1, 1)))
        var writes = 0
        val transport = object : SyncTransport {
            override suspend fun peers(self: String) = emptyList<Peer>()
            override suspend fun readLog(file: PeerFile) = ""
            override suspend fun writeLog(self: String, name: String, content: String) { delay(50); writes++ }
            override suspend fun announce(self: String, protocol: Int, nickname: String) {}
        }
        val runner = SyncRunner(db, state, transport, "Celular")
        val gate = SyncGate()
        listOf(async { gate.exclusive { runner.run() } }, async { gate.exclusive { runner.run() } }).awaitAll()
        assertEquals(1, writes)
        db.close()
    }
}
