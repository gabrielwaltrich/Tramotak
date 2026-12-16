package io.github.gabrielwaltrich.tramotak.questions

import io.github.gabrielwaltrich.tramotak.data.QuestionEntity
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuestionEngineTest {
    @Test fun `corrige todos os 5 tipos de questao`() {
        assertEquals(true, QuestionEngine.grade(QuestionKeyData("single", correct = "o2"), 2.0, QuestionAnswerData("single", choice = "o2")).correct)
        assertEquals(false, QuestionEngine.grade(QuestionKeyData("single", correct = "o2"), 2.0, QuestionAnswerData("single", choice = "o1")).correct)

        assertEquals(true, QuestionEngine.grade(QuestionKeyData("multiple", correctList = listOf("o1", "o3")), 1.0, QuestionAnswerData("multiple", choices = listOf("o3", "o1"))).correct)
        assertEquals(false, QuestionEngine.grade(QuestionKeyData("multiple", correctList = listOf("o1", "o3")), 1.0, QuestionAnswerData("multiple", choices = listOf("o1"))).correct)

        assertEquals(true, QuestionEngine.grade(QuestionKeyData("truefalse", correctBool = false), 1.0, QuestionAnswerData("truefalse", value = false)).correct)
        assertEquals(true, QuestionEngine.grade(QuestionKeyData("short", accepted = listOf("São Paulo")), 1.0, QuestionAnswerData("short", text = "sao   paulo")).correct)
        assertNull(QuestionEngine.grade(QuestionKeyData("essay", reference = "Explicar"), 5.0, QuestionAnswerData("essay", text = "Minha resposta")).correct)
    }

    @Test fun `ida e volta JSON, CSV e GIFT preservam questoes`() {
        val qs = listOf(
            QuestionEntity("q1", "b1", "single", "Capital do Brasil?", QuestionEngine.json.encodeToString(listOf(QuestionOption("o1", "Rio"), QuestionOption("o2", "Brasília"))), QuestionEngine.json.encodeToString(QuestionKeyData("single", correct = "o2")), "Desde 1960", "Geografia", 2, 1.0, 1, 1),
            QuestionEntity("q2", "b1", "truefalse", "2 + 2 = 4", "[]", QuestionEngine.json.encodeToString(QuestionKeyData("truefalse", correctBool = true)), "", "Matemática", 1, 1.0, 2, 2),
            QuestionEntity("q3", "b1", "short", "Protocolo da web?", "[]", QuestionEngine.json.encodeToString(QuestionKeyData("short", accepted = listOf("HTTP", "HTTPS"))), "", "Redes", 2, 1.0, 3, 3),
        )
        val json = QuestionEngine.exportJson("Geral", "Desc", qs)
        assertEquals(3, QuestionEngine.parseJson(json).questions.size)

        val csv = QuestionEngine.exportCsv(qs)
        assertEquals(3, QuestionEngine.parseCsv(csv).questions.size)

        val gift = QuestionEngine.exportGift(qs)
        val parsedGift = QuestionEngine.parseGift(gift)
        assertEquals(3, parsedGift.questions.size)
        assertTrue(QuestionEngine.formatMathText("Valor de \$x^2 + \\alpha \\le \\beta\$").contains("x² + α ≤ β"))
    }
}
