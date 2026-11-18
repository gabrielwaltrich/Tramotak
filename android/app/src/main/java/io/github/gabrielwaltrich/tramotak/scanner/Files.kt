package io.github.gabrielwaltrich.tramotak.scanner

import java.text.Collator
import java.util.Locale

/** Porta de `src/main/scanner/files.ts`, `naturalSort.ts`, `titles.ts` e `subtitles.ts` do desktop. */
enum class FileClass { VIDEO, TEXT, SUBTITLE, DOCUMENT, IGNORED }

enum class Numbering { DOT, DASH, NONE }

object Files {
    private val VIDEO = setOf(".mp4", ".m4v", ".webm", ".mkv", ".mov", ".avi", ".wmv", ".flv")
    private val TEXT = setOf(".md", ".markdown", ".html", ".htm", ".txt")
    private val SUBTITLE = setOf(".srt", ".vtt")
    private val DOCUMENT = setOf(
        ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".odt", ".odp", ".ods",
        ".csv", ".zip", ".rar", ".7z", ".epub", ".png", ".jpg", ".jpeg", ".gif", ".webp",
        ".mp3", ".m4a", ".wav", ".ogg", ".py", ".js", ".ts", ".json", ".ipynb", ".sql",
    )
    private val JUNK = setOf("thumbs.db", "desktop.ini", ".ds_store", "icon\r")

    /** Extensão com o ponto (como o `extname` do Node): ".mp4"; vazio se não houver ou se o nome começa com ponto. */
    fun extname(name: String): String {
        val i = name.lastIndexOf('.')
        return if (i <= 0) "" else name.substring(i)
    }

    fun baseName(name: String): String = name.substring(0, name.length - extname(name).length)

    fun isIgnored(name: String): Boolean =
        name.startsWith(".") || name.startsWith("~$") || name.lowercase(Locale.ROOT) in JUNK

    fun classify(name: String): FileClass {
        if (isIgnored(name)) return FileClass.IGNORED
        val ext = extname(name).lowercase(Locale.ROOT)
        return when (ext) {
            in VIDEO -> FileClass.VIDEO
            in SUBTITLE -> FileClass.SUBTITLE
            in TEXT -> FileClass.TEXT
            in DOCUMENT -> FileClass.DOCUMENT
            else -> FileClass.IGNORED
        }
    }
}

/** Ordenação natural ("2 Aula" antes de "10 Aula"), sem diferenciar maiúsculas nem acentos, como o `Intl.Collator` do desktop. */
object NaturalSort : Comparator<String> {
    private val collator: Collator = Collator.getInstance(Locale("pt", "BR")).apply { strength = Collator.PRIMARY }
    private val CHUNK = Regex("\\d+|\\D+")

    override fun compare(a: String, b: String): Int {
        val x = CHUNK.findAll(a).map { it.value }.toList()
        val y = CHUNK.findAll(b).map { it.value }.toList()
        for (i in 0 until minOf(x.size, y.size)) {
            val p = x[i]
            val q = y[i]
            val c = if (p[0].isDigit() && q[0].isDigit()) {
                val np = p.trimStart('0').ifEmpty { "0" }
                val nq = q.trimStart('0').ifEmpty { "0" }
                if (np.length != nq.length) np.length.compareTo(nq.length) else np.compareTo(nq)
            } else {
                collator.compare(p, q)
            }
            if (c != 0) return c
        }
        return x.size.compareTo(y.size)
    }
}

object Titles {
    private val DOT = Regex("^\\s*\\d+(?:\\.\\d+)*\\s*[.)]\\s*")
    private val DASH = Regex("^\\s*\\d+(?:\\.\\d+)*\\s*[-–—_]\\s*")

    /** Nome sem extensão e sem o prefixo numérico escolhido ("1. Introdução.mp4" → "Introdução"). */
    fun clean(name: String, numbering: Numbering, isFile: Boolean = true): String {
        val base = if (isFile) Files.baseName(name) else name
        if (numbering == Numbering.NONE) return base.trim().ifEmpty { name }
        val stripped = base.replace(if (numbering == Numbering.DOT) DOT else DASH, "").trim()
        return stripped.ifEmpty { base.trim().ifEmpty { name } }
    }
}

object Subtitles {
    private val LANG = Regex("^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?$")

    /** Idioma do sufixo (`aula.pt-BR.srt` → "pt-BR"); `Match(null)` sem sufixo; `null` se a legenda não é deste vídeo. */
    data class Match(val lang: String?)

    fun match(videoBase: String, subtitle: String): Match? {
        val base = Files.baseName(subtitle)
        if (base == videoBase) return Match(null)
        if (!base.startsWith("$videoBase.")) return null
        val suffix = base.substring(videoBase.length + 1)
        return if (LANG.matches(suffix)) Match(suffix.replace('_', '-')) else null
    }
}
