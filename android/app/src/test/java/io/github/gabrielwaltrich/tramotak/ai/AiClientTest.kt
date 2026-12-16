package io.github.gabrielwaltrich.tramotak.ai

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.auth.SecretCipher
import io.github.gabrielwaltrich.tramotak.drive.Http
import io.github.gabrielwaltrich.tramotak.drive.HttpResult
import io.github.gabrielwaltrich.tramotak.ui.Appearance
import io.github.gabrielwaltrich.tramotak.ui.AppearanceCatalog
import io.github.gabrielwaltrich.tramotak.updates.UpdateChecker
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class AiClientTest {
    private val plainCipher = object : SecretCipher {
        override fun encrypt(plain: ByteArray) = plain
        override fun decrypt(sealed: ByteArray) = sealed
    }

    @Test fun `gera flashcards e revisao rapida extraindo JSON e guardando chave cifrada`() = runBlocking {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val store = AiKeyStore(ctx.getSharedPreferences("ai_test", 0), plainCipher)
        store.save("gemini", "AIza-fake")
        assertTrue(store.hasKey("gemini"))

        val fakeHttp = Http { _, url, _, _ ->
            assertTrue(url.contains("generativelanguage.googleapis.com"))
            val text = """```json
                [{"front":"O que e DNS?","back":"Traduz nomes em IPs"}]
                ```""".trimIndent()
            val escaped = text.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
            HttpResult(200, """{"candidates":[{"content":{"parts":[{"text":"$escaped"}]}}]}""".toByteArray())
        }
        val client = AiClient(store, fakeHttp)
        val cards = client.generateFlashcards(AiConfig(provider = "gemini"), "Conteudo sobre DNS e redes", 1)
        assertEquals(1, cards.size)
        assertEquals("O que e DNS?", cards[0].front)
    }

    @Test fun `verifica versoes e serializacao de aparencia`() {
        assertTrue(UpdateChecker.isNewer("1.0.0", "0.9.0"))
        assertTrue(UpdateChecker.isNewer("0.10.0", "0.9.9"))
        assertFalse(UpdateChecker.isNewer("0.1.0", "0.1.0"))
        assertFalse(UpdateChecker.isNewer("0.1.0", "0.2.0"))

        val a = Appearance(theme = "paper", accent = "amber", density = "large", font = "serif", dynamicColor = false, reduceMotion = true)
        assertEquals(a, AppearanceCatalog.parse(AppearanceCatalog.encode(a)))
    }
}
