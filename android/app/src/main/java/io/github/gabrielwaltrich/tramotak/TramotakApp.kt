package io.github.gabrielwaltrich.tramotak

import android.app.Application
import android.content.Context
import androidx.room.Room
import io.github.gabrielwaltrich.tramotak.auth.AuthManager
import io.github.gabrielwaltrich.tramotak.auth.KeystoreCipher
import io.github.gabrielwaltrich.tramotak.auth.TokenStore
import io.github.gabrielwaltrich.tramotak.drive.DriveApi
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import io.github.gabrielwaltrich.tramotak.sync.DeviceState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/** Dono do banco e do repositório; vive enquanto o processo viver. */
class TramotakApp : Application() {
    lateinit var db: AppDatabase
        private set
    lateinit var device: DeviceState
        private set
    lateinit var repo: Repository
        private set

    /** Para trabalho que precisa terminar mesmo depois de a tela sair (ex.: salvar a posição do vídeo). */
    val appScope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.IO)

    lateinit var auth: AuthManager
        private set
    lateinit var drive: DriveApi
        private set
    lateinit var pomodoro: io.github.gabrielwaltrich.tramotak.pomodoro.PomodoroController
        private set
    lateinit var planner: io.github.gabrielwaltrich.tramotak.planner.PlannerRepository
        private set

    val syncGate = io.github.gabrielwaltrich.tramotak.background.SyncGate()

    /** Uma rodada de sincronização com o Drive (uma por vez, mesmo com toques repetidos). */
    suspend fun syncNow(): io.github.gabrielwaltrich.tramotak.sync.SyncSummary = syncGate.exclusive {
        val saved = object : io.github.gabrielwaltrich.tramotak.sync.DriveSyncTransport.SavedValue {
            override suspend fun get() = db.sync().kv("sync.driveFolder")
            override suspend fun set(value: String) = db.sync().putKv(io.github.gabrielwaltrich.tramotak.data.KvEntity("sync.driveFolder", value))
        }
        val summary = io.github.gabrielwaltrich.tramotak.sync.SyncRunner(db, device, io.github.gabrielwaltrich.tramotak.sync.DriveSyncTransport(drive, saved), android.os.Build.MODEL ?: "Android").run()
        device.persist()
        db.sync().putKv(io.github.gabrielwaltrich.tramotak.data.KvEntity("sync.lastAt", (System.currentTimeMillis() / 1000).toString()))
        summary
    }

    override fun onCreate() {
        super.onCreate()
        db = Room.databaseBuilder(this, AppDatabase::class.java, "tramotak.db")
            .addMigrations(io.github.gabrielwaltrich.tramotak.data.MIGRATION_1_2, io.github.gabrielwaltrich.tramotak.data.MIGRATION_2_3)
            .build()
        device = runBlocking(Dispatchers.IO) { DeviceState.load(db) }
        repo = Repository(db, SyncRecorder(db.sync(), device.clock))
        auth = AuthManager(this, BuildConfig.GOOGLE_CLIENT_ID, TokenStore(getSharedPreferences("auth", Context.MODE_PRIVATE), KeystoreCipher.create()))
        drive = DriveApi(auth)
        pomodoro = io.github.gabrielwaltrich.tramotak.pomodoro.PomodoroController(this, db, repo, appScope)
        planner = io.github.gabrielwaltrich.tramotak.planner.PlannerRepository(db)
        appScope.launch { pomodoro.load() }
        // Agendar não pode derrubar o app (nem os testes, onde o WorkManager não está inicializado).
        runCatching { io.github.gabrielwaltrich.tramotak.background.SyncScheduler.schedule(this) }
    }

}
