package io.github.gabrielwaltrich.tramotak.notebooks

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream

@Serializable
data class InkPoint(val x: Float, val y: Float, val pressure: Float = 0.5f)

@Serializable
data class InkStroke(val colorHex: String = "#1A54C5", val width: Float = 4f, val points: List<InkPoint> = emptyList())

/** Desenho à mão / caneta (stylus) e exportação vetorial de página de caderno para PDF 1.4 A4 (P7). */
object NotebookPdf {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun parseStrokes(raw: String): List<InkStroke> =
        runCatching { json.decodeFromString<List<InkStroke>>(raw) }.getOrDefault(emptyList())

    fun encodeStrokes(strokes: List<InkStroke>): String = json.encodeToString(strokes)

    private fun pdfEscape(text: String): String = buildString {
        for (ch in text) {
            val code = ch.code
            when (ch) {
                '\\' -> append("\\\\")
                '(' -> append("\\(")
                ')' -> append("\\)")
                else -> if (code in 32..255) append(ch) else append(' ')
            }
        }
    }

    private fun hexToRgb(hex: String): Triple<Float, Float, Float> {
        val clean = hex.removePrefix("#")
        if (clean.length != 6) return Triple(0.1f, 0.1f, 0.1f)
        val r = (clean.substring(0, 2).toIntOrNull(16) ?: 0) / 255f
        val g = (clean.substring(2, 4).toIntOrNull(16) ?: 0) / 255f
        val b = (clean.substring(4, 6).toIntOrNull(16) ?: 0) / 255f
        return Triple(r, g, b)
    }

    /** Exporta título, texto Markdown e traços vetoriais da caneta para um arquivo PDF 1.4 A4 válido. */
    fun exportPagePdf(title: String, contentMd: String, strokes: List<InkStroke>): ByteArray {
        val pageW = 595f
        val pageH = 842f
        val margin = 44f
        val pages = mutableListOf<String>()
        var stream = StringBuilder()
        var y = pageH - margin

        fun flushPage() {
            pages += stream.toString()
            stream = StringBuilder()
            y = pageH - margin
        }

        fun drawText(line: String, size: Float, bold: Boolean = false) {
            if (y < margin + size) flushPage()
            val font = if (bold) "/F2" else "/F1"
            stream.append("BT $font $size Tf 0 0 0 rg $margin $y Td (${pdfEscape(line)}) Tj ET\n")
            y -= size + 5f
        }

        drawText(title.ifBlank { "Página sem título" }, 18f, bold = true)
        y -= 6f

        for (rawLine in contentMd.lines()) {
            val isHeading = rawLine.startsWith("#")
            val clean = rawLine.trimStart('#', ' ')
            val wrapped = if (clean.isEmpty()) listOf("") else clean.chunked(78)
            for (line in wrapped) {
                drawText(line, if (isHeading) 14f else 11.5f, bold = isHeading)
            }
        }

        if (strokes.isNotEmpty()) {
            val boxH = 240f
            val boxW = pageW - margin * 2
            if (y - boxH < margin) flushPage()
            val topY = y - 10f
            val bottomY = topY - boxH
            stream.append("0.75 0.75 0.75 RG 0.8 w $margin $bottomY $boxW $boxH re S\n")
            for (s in strokes) {
                if (s.points.size < 2) continue
                val (r, g, b) = hexToRgb(s.colorHex)
                val sw = (s.width.coerceIn(1f, 20f) * 0.6f)
                stream.append("%.3f %.3f %.3f RG %.2f w 1 J 1 j ".format(java.util.Locale.US, r, g, b, sw))
                s.points.forEachIndexed { i, pt ->
                    val px = margin + pt.x.coerceIn(0f, 1f) * boxW
                    val py = topY - pt.y.coerceIn(0f, 1f) * boxH
                    stream.append("%.1f %.1f %s ".format(java.util.Locale.US, px, py, if (i == 0) "m" else "l"))
                }
                stream.append("S\n")
            }
        }
        pages += stream.toString()

        // Monta estrutura PDF 1.4 com xref válido.
        val out = ByteArrayOutputStream()
        val offsets = mutableListOf<Int>()
        fun write(s: String) = out.write(s.toByteArray(Charsets.ISO_8859_1))
        fun addObj(body: String): Int {
            offsets += out.size()
            val id = offsets.size
            write("$id 0 obj\n$body\nendobj\n")
            return id
        }
        write("%PDF-1.4\n")
        val catalogId = 1
        val pagesId = 2
        val font1Id = 3
        val font2Id = 4
        // Reserva placeholders: escrevemos na ordem 1..N calculando IDs exatos.
        val pageIds = pages.indices.map { 5 + it * 2 }
        val kids = pageIds.joinToString(" ") { "$it 0 R" }
        addObj("<< /Type /Catalog /Pages $pagesId 0 R >>")
        addObj("<< /Type /Pages /Kids [$kids] /Count ${pages.size} >>")
        addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
        addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
        pages.forEachIndexed { idx, content ->
            val contentId = pageIds[idx] + 1
            addObj("<< /Type /Page /Parent $pagesId 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 $font1Id 0 R /F2 $font2Id 0 R >> >> /Contents $contentId 0 R >>")
            val bytes = content.toByteArray(Charsets.ISO_8859_1)
            addObj("<< /Length ${bytes.size} >>\nstream\n$content\nendstream")
        }
        val xrefOffset = out.size()
        write("xref\n0 ${offsets.size + 1}\n0000000000 65535 f \n")
        for (off in offsets) write("%010d 00000 n \n".format(off))
        write("trailer\n<< /Size ${offsets.size + 1} /Root $catalogId 0 R >>\nstartxref\n$xrefOffset\n%%EOF\n")
        return out.toByteArray()
    }
}
