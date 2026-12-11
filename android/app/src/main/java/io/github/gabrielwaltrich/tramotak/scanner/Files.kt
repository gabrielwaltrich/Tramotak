package io.github.gabrielwaltrich.tramotak.scanner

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

/**
 * Espaços do `\s` e do `String.prototype.trim` do JavaScript (ECMAScript WhiteSpace + LineTerminator). O `\s` do Java só
 * casa ASCII e o `trim()` do Kotlin não remove NBSP/BOM: sem isso "1.\u00a0Introdução.mp4" teria título diferente em cada lado.
 */
object JsText {
    const val WS = "\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    private val WS_CHAR = Regex("[$WS]")
    fun trim(s: String): String = s.trim { WS_CHAR.matches(it.toString()) }
}

/**
 * Ordenação natural ("2 Aula" antes de "10 Aula"), sem diferenciar maiúsculas nem acentos. Usa o ICU do Android com
 * ordenação numérica: é o mesmo motor do `Intl.Collator('pt-BR', {numeric: true, sensitivity: 'base'})` do desktop.
 */
object NaturalSort : Comparator<String> {
    private val collator: android.icu.text.Collator = android.icu.text.Collator.getInstance(android.icu.util.ULocale("pt-BR")).apply {
        strength = android.icu.text.Collator.PRIMARY
        (this as android.icu.text.RuleBasedCollator).numericCollation = true
    }

    override fun compare(a: String, b: String): Int = collator.compare(a, b)
}

object Titles {
    private val DOT = Regex("^[${JsText.WS}]*\\d+(?:\\.\\d+)*[${JsText.WS}]*[.)][${JsText.WS}]*")
    private val DASH = Regex("^[${JsText.WS}]*\\d+(?:\\.\\d+)*[${JsText.WS}]*[-–—_][${JsText.WS}]*")

    /** Nome sem extensão e sem o prefixo numérico escolhido ("1. Introdução.mp4" → "Introdução"). */
    fun clean(name: String, numbering: Numbering, isFile: Boolean = true): String {
        val base = if (isFile) Files.baseName(name) else name
        if (numbering == Numbering.NONE) return JsText.trim(base).ifEmpty { name }
        val stripped = JsText.trim(base.replace(if (numbering == Numbering.DOT) DOT else DASH, ""))
        return stripped.ifEmpty { JsText.trim(base).ifEmpty { name } }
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
