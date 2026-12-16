package io.github.gabrielwaltrich.tramotak

import android.app.Application
import android.content.Context
import androidx.room.Room
import io.github.gabrielwaltrich.tramotak.ai.AiClient
import io.github.gabrielwaltrich.tramotak.ai.AiKeyStore
import io.github.gabrielwaltrich.tramotak.auth.AuthManager
import io.github.gabrielwaltrich.tramotak.auth.KeystoreCipher
import io.github.gabrielwaltrich.tramotak.auth.TokenStore
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.MIGRATION_1_2
import io.github.gabrielwaltrich.tramotak.data.MIGRATION_2_3
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import io.github.gabrielwaltrich.tramotak.drive.DriveApi
import io.github.gabrielwaltrich.tramotak.drive.DriveBackup
import io.github.gabrielwaltrich.tramotak.drive.OfflineCache
import io.github.gabrielwaltrich.tramotak.planner.PlannerRepository
import io.github.gabrielwaltrich.tramotak.pomodoro.PomodoroController
import io.github.gabrielwaltrich.tramotak.sync.DeviceState
import io.github.gabrielwaltrich.tramotak.sync.DriveSyncTransport
import io.github.gabrielwaltrich.tramotak.sync.SyncRunner
import io.github.gabrielwaltrich.tramotak.sync.SyncSummary
import io.github.gabrielwaltrich.tramotak.ui.Appearance
import io.github.gabrielwaltrich.tramotak.ui.AppearanceCatalog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/** Dono do banco, repositórios e serviços; vive enquanto o processo viver. */
class TramotakApp : Application() {
    lateinit var db: AppDatabase
        private set
    lateinit var device: DeviceState
        private set
    lateinit var repo: Repository
        private set
    lateinit var auth: AuthManager
        private set
    lateinit var drive: DriveApi
        private set
    lateinit var pomodoro: PomodoroController
        private set
    lateinit var planner: PlannerRepository
        private set
    lateinit var aiKeys: AiKeyStore
        private set
    lateinit var ai: AiClient
        private set
    lateinit var offline: OfflineCache
        private set
    lateinit var driveBackup: DriveBackup
        private set

    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val syncGate = io.github.gabrielwaltrich.tramotak.background.SyncGate()

    private val _appearance = MutableStateFlow(Appearance())
    val appearance: StateFlow<Appearance> = _appearance.asStateFlow()

    fun updateAppearance(next: Appearance) {
        _appearance.value = next
        appScope.launch { db.sync().putKv(KvEntity("appearance.json", AppearanceCatalog.encode(next))) }
    }

    /** Uma rodada de sincronização com o Drive (uma por vez, mesmo com toques repetidos). */
    suspend fun syncNow(): SyncSummary = syncGate.exclusive {
        val saved = object : DriveSyncTransport.SavedValue {
            override suspend fun get() = db.sync().kv("sync.driveFolder")
            override suspend fun set(value: String) = db.sync().putKv(KvEntity("sync.driveFolder", value))
        }
        val summary = SyncRunner(db, device, DriveSyncTransport(drive, saved), android.os.Build.MODEL ?: "Android").run()
        device.persist()
        db.sync().putKv(KvEntity("sync.lastAt", (System.currentTimeMillis() / 1000).toString()))
        summary
    }

    override fun onCreate() {
        super.onCreate()
        db = Room.databaseBuilder(this, AppDatabase::class.java, "tramotak.db")
            .addMigrations(MIGRATION_1_2, MIGRATION_2_3)
            .build()
        device = runBlocking(Dispatchers.IO) { DeviceState.load(db) }
        repo = Repository(db, SyncRecorder(db.sync(), device.clock))
        auth = AuthManager(this, BuildConfig.GOOGLE_CLIENT_ID, TokenStore(getSharedPreferences("auth", Context.MODE_PRIVATE), KeystoreCipher.create()))
        drive = DriveApi(auth)
        pomodoro = PomodoroController(this, db, repo, appScope)
        planner = PlannerRepository(db)
        aiKeys = AiKeyStore.create(this)
        ai = AiClient(aiKeys)
        offline = OfflineCache(this, db, drive)
        driveBackup = DriveBackup(this, db, drive)
        appScope.launch {
            pomodoro.load()
            _appearance.value = AppearanceCatalog.parse(db.sync().kv("appearance.json"))
        }
        runCatching { io.github.gabrielwaltrich.tramotak.background.SyncScheduler.schedule(this) }
    }
}
