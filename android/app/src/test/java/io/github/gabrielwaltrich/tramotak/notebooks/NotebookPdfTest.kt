package io.github.gabrielwaltrich.tramotak.notebooks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class NotebookPdfTest {
    @Test fun `serializa tracos e exporta PDF valido`() {
        val strokes = listOf(InkStroke("#1A54C5", 4f, listOf(InkPoint(0.1f, 0.1f, 0.7f), InkPoint(0.8f, 0.6f, 0.9f))))
        val decoded = NotebookPdf.parseStrokes(NotebookPdf.encodeStrokes(strokes))
        assertEquals(1, decoded.size)
        assertEquals(2, decoded[0].points.size)

        val pdf = NotebookPdf.exportPagePdf("Resumo Linux", "# Permissões\nchmod 755 script.sh", strokes)
        assertTrue(pdf.size > 200)
        assertEquals("%PDF-", pdf.copyOfRange(0, 5).decodeToString())
    }
}
