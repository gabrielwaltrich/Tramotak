package io.github.gabrielwaltrich.tramotak.srs

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.CardEntity
import io.github.gabrielwaltrich.tramotak.data.DeckEntity
import io.github.gabrielwaltrich.tramotak.data.ReviewEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class AnkiCodecTest {
    private val ctx: Context get() = ApplicationProvider.getApplicationContext()

    @Test fun `leitura e formatacao de etapas de aprendizado`() {
        assertEquals(listOf(1.0, 10.0), AnkiCodec.parseSteps("1, 10"))
        assertEquals(listOf(1.0, 60.0), AnkiCodec.parseSteps("1m 1h"))
        assertEquals(emptyList<Double>(), AnkiCodec.parseSteps("   "))
        assertNull(AnkiCodec.parseSteps("abc"))
        assertEquals("1m, 1h", AnkiCodec.formatSteps(listOf(1.0, 60.0)))
    }

    @Test fun `importa texto tabulado com cabecalhos do Anki e cloze`() {
        val text = """
            #separator:tab
            #html:true
            O que e <b>HTTP</b>?	Protocolo de transferencia	Fonte	Baralho	tag
            A capital da Franca e {{c1::Paris::cidade}}.	Europa
        """.trimIndent()
        val parsed = AnkiCodec.parseText(text, "Web")
        assertEquals("Web", parsed.title)
        assertEquals(2, parsed.cards.size)
        assertEquals("O que e HTTP?", parsed.cards[0].front)
        assertEquals("Protocolo de transferencia", parsed.cards[0].back)
        assertEquals("A capital da Franca e [cidade].", parsed.cards[1].front)
        assertTrue(parsed.cards[1].back.contains("Paris"))
        assertTrue(parsed.cards[1].back.contains("Europa"))
    }

    @Test fun `ida e volta de pacote apkg preserva baralho e cartas`() {
        val deck = DeckEntity("d1", "Redes::TCP", createdAt = 100)
        val cards = listOf(
            CardEntity("c1", "d1", "O que e SYN?", "Abertura do handshake", state = "review", intervalDays = 7, due = 1_700_600_000, reps = 3, stability = 7.5, difficulty = 4.2, lastReviewAt = 1_700_000_000, createdAt = 100),
            CardEntity("c2", "d1", "Porta do HTTPS", "443", createdAt = 101),
        )
        val reviews = listOf(
            ReviewEntity("r1", "c1", 3, 1_700_000_000, "new", 0, intervalAfter = 1, durationMs = 2400),
        )
        val apkg = AnkiCodec.buildApkg(deck, cards, reviews, ctx.cacheDir, "dev1", includeSchedule = true, now = 1_700_000_000)
        assertTrue(apkg.size > 1000)
        val parsed = AnkiCodec.parseApkg(apkg, ctx.cacheDir, "fallback")
        assertEquals("Redes › TCP", parsed.title)
        assertEquals(2, parsed.cards.size)
        assertEquals("O que e SYN?", parsed.cards[0].front)
        assertEquals("Abertura do handshake", parsed.cards[0].back)
        assertEquals("443", parsed.cards[1].back)
    }

    @Test fun `exporta e reimporta texto sem perder cartas`() {
        val deck = DeckEntity("d1", "Linux", createdAt = 100)
        val cards = listOf(CardEntity("c1", "d1", "chmod", "Altera permissoes", createdAt = 100))
        val text = AnkiCodec.buildText(deck, cards) { "Aula 1 · 1:20" }
        assertTrue(text.contains("#separator:tab"))
        assertTrue(text.contains("Aula 1 · 1:20"))
        val reimported = AnkiCodec.parseText(text, "Linux")
        assertEquals(1, reimported.cards.size)
        assertEquals("chmod", reimported.cards[0].front)
        assertEquals("Altera permissoes", reimported.cards[0].back)
    }
}
