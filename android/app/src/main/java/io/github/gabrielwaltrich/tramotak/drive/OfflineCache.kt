package io.github.gabrielwaltrich.tramotak.drive

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.OfflineFileEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Modo offline por curso (P10 / M5): baixa aulas escolhidas do Google Drive para o armazenamento privado do app,
 * respeitando a opção "Só Wi-Fi" por padrão, e permite gerenciar/limpar o espaço usado.
 */
class OfflineCache(private val context: Context, private val db: AppDatabase, private val api: DriveApi) {
    private val dir: File get() = File(context.filesDir, "offline_lessons").apply { mkdirs() }

    fun isOnWifi(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    suspend fun downloadLesson(lesson: LessonEntity, wifiOnly: Boolean = true): OfflineFileEntity {
        if (lesson.fileId.startsWith(CONTENT_PREFIX) || lesson.fileId.isBlank()) {
            throw IllegalStateException("Esta aula já está no aparelho.")
        }
        if (wifiOnly && !isOnWifi()) {
            throw IllegalStateException("Conecte-se ao Wi-Fi para baixar aulas (ou desligue 'Só Wi-Fi' nos Ajustes).")
        }
        val safeName = "${lesson.courseId.hashCode()}_${lesson.relPath.hashCode()}.${lesson.relPath.substringAfterLast('.', "bin")}"
        val target = File(dir, safeName)
        val bytes = withContext(Dispatchers.IO) {
            val data = api.downloadBytes(lesson.fileId)
            target.writeBytes(data)
            data.size.toLong()
        }
        val entry = OfflineFileEntity(lesson.courseId, lesson.relPath, lesson.fileId, target.absolutePath, bytes, System.currentTimeMillis() / 1000)
        db.aiLocal().putOffline(entry)
        return entry
    }

    suspend fun removeLesson(courseId: String, relPath: String) {
        val existing = db.aiLocal().offlineFile(courseId, relPath)
        if (existing != null) runCatching { File(existing.localPath).delete() }
        db.aiLocal().deleteOffline(courseId, relPath)
    }

    suspend fun clearAll(): Long {
        val all = db.aiLocal().allOfflineSnapshot()
        var freed = 0L
        for (f in all) {
            freed += f.bytes
            runCatching { File(f.localPath).delete() }
        }
        db.aiLocal().clearAllOffline()
        return freed
    }

    suspend fun totalBytes(): Long = db.aiLocal().allOfflineSnapshot().sumOf { it.bytes }
}
