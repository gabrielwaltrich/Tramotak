package io.github.gabrielwaltrich.tramotak.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Guarda a imagem escolhida (reduzida a no máximo 1024 px, JPEG) no armazenamento do app. Devolve o caminho do arquivo. */
object Covers {
    private const val MAX_SIDE = 1024

    suspend fun save(context: Context, source: Uri, courseId: String): String = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(source)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        require(bounds.outWidth > 0 && bounds.outHeight > 0) { "Não foi possível ler esta imagem." }
        var sample = 1
        while (bounds.outWidth / sample > MAX_SIDE * 2 || bounds.outHeight / sample > MAX_SIDE * 2) sample *= 2
        val bitmap = context.contentResolver.openInputStream(source)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
            ?: error("Não foi possível ler esta imagem.")
        val scale = MAX_SIDE.toFloat() / maxOf(bitmap.width, bitmap.height)
        val scaled = if (scale < 1f) Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).toInt().coerceAtLeast(1), (bitmap.height * scale).toInt().coerceAtLeast(1), true) else bitmap
        val dir = File(context.filesDir, "covers").apply { mkdirs() }
        // Nome novo a cada troca: o cache de imagem da lista nunca mostra a capa antiga.
        val file = File(dir, "${courseId.hashCode().toUInt()}-${System.currentTimeMillis()}.jpg")
        file.outputStream().use { scaled.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        file.absolutePath
    }

    fun delete(path: String?) {
        if (path != null) runCatching { File(path).delete() }
    }
}
