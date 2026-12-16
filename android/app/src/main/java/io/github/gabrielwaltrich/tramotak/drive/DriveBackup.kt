package io.github.gabrielwaltrich.tramotak.drive

import android.content.Context
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.RawSync
import io.github.gabrielwaltrich.tramotak.data.Repository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class DriveBackupEntry(val id: String, val name: String, val sizeBytes: Long, val modifiedMs: Long)

/**
 * Backup e restauração do banco local (`tramotak.db`) para a pasta `Tramotak Backups` no Google Drive (M5/P11).
 * Ao restaurar, gera nova identidade de sincronização (`deviceId` novo) para não colidir com logs antigos (issue 013).
 */
class DriveBackup(private val context: Context, private val db: AppDatabase, private val api: DriveApi) {
    companion object {
        const val FOLDER_NAME = "Tramotak Backups"
        const val PREFIX = "Tramotak-Android-"
        const val KEEP_RECENT = 7
    }

    private suspend fun folderId(): String {
        val saved = db.sync().kv("backup.driveFolder")
        val id = api.ensureFolder(FOLDER_NAME, saved)
        if (id != saved) db.sync().putKv(KvEntity("backup.driveFolder", id))
        return id
    }

    suspend fun backupNow(): String = withContext(Dispatchers.IO) {
        val dir = folderId()
        // Força checkpoint do WAL antes de copiar o arquivo do banco.
        runCatching { db.openHelper.writableDatabase.query("PRAGMA wal_checkpoint(FULL)").use { it.moveToFirst() } }
        val dbFile = context.getDatabasePath("tramotak.db")
        if (!dbFile.exists()) throw IllegalStateException("Banco de dados ainda não existe.")
        val stamp = SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(Date())
        val name = "$PREFIX$stamp.db"
        val bytes = dbFile.readBytes()
        api.upload(name, dir, bytes)
        // Mantém os 7 mais recentes e move os antigos para a lixeira.
        val all = api.files(dir).filter { it.name.startsWith(PREFIX) && it.name.endsWith(".db") }.sortedByDescending { it.name }
        for (old in all.drop(KEEP_RECENT)) runCatching { api.trashFile(old.id) }
        db.sync().putKv(KvEntity("backup.lastAt", (System.currentTimeMillis() / 1000).toString()))
        name
    }

    suspend fun listBackups(): List<DriveBackupEntry> = withContext(Dispatchers.IO) {
        val dir = folderId()
        api.files(dir)
            .filter { it.name.endsWith(".db") }
            .sortedByDescending { it.modifiedMs }
            .map { DriveBackupEntry(it.id, it.name, it.size, it.modifiedMs) }
    }

    /** Baixa o backup e substitui o banco local após validar cabeçalho SQLite; reinicie o app em seguida. */
    suspend fun restoreBackup(fileId: String) = withContext(Dispatchers.IO) {
        val bytes = api.downloadBytes(fileId)
        val header = "SQLite format 3\u0000".toByteArray()
        if (bytes.size < header.size || !bytes.copyOfRange(0, header.size).contentEquals(header)) {
            throw IllegalArgumentException("Arquivo não é um banco SQLite válido.")
        }
        val dbFile = context.getDatabasePath("tramotak.db")
        val tmp = File(context.cacheDir, "restore-tmp.db")
        tmp.writeBytes(bytes)
        // Rota identidade de sync no banco restaurado antes de substituir (docs/SYNC.md §7 / issue 013).
        val restoredDb = android.database.sqlite.SQLiteDatabase.openDatabase(tmp.absolutePath, null, android.database.sqlite.SQLiteDatabase.OPEN_READWRITE)
        try {
            val newDev = Repository.newId()
            restoredDb.execSQL("INSERT OR REPLACE INTO kv (`key`, value) VALUES ('sync.deviceId', ?)", arrayOf(newDev))
            restoredDb.execSQL("DELETE FROM kv WHERE `key` = 'sync.driveFolder'")
            restoredDb.execSQL("DELETE FROM sync_cursor")
            restoredDb.execSQL("UPDATE sync_log SET sent = 0")
        } finally {
            restoredDb.close()
        }
        db.close()
        File("${dbFile.absolutePath}-wal").delete()
        File("${dbFile.absolutePath}-shm").delete()
        tmp.copyTo(dbFile, overwrite = true)
        tmp.delete()
    }
}
