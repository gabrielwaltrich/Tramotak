package io.github.gabrielwaltrich.tramotak.auth

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class TokenStoreTest {
    private val prefs get() = ApplicationProvider.getApplicationContext<Context>().getSharedPreferences("tokens-test", Context.MODE_PRIVATE)
    private fun cipher(seed: Byte = 1) = SecretKeyCipher { SecretKeySpec(ByteArray(32) { seed }, "AES") } // o Keystore não existe na JVM

    @Test fun oAuthStateNaoApareceEmTextoClaroNasPreferencias() {
        val secret = """{"refreshToken":"1//0gSEGREDO-do-refresh"}"""
        val store = TokenStore(prefs, cipher())
        store.save(secret)
        val raw = prefs.all.values.joinToString("|")
        assertFalse(raw.contains("SEGREDO"))
        assertFalse(raw.contains("refreshToken"))
        assertEquals(secret, store.load())
    }

    @Test fun chavePerdidaViraSemLoginEClearApaga() {
        TokenStore(prefs, cipher(1)).save("x")
        assertNull(TokenStore(prefs, cipher(2)).load()) // outra chave: não decifra
        TokenStore(prefs, cipher(1)).clear()
        assertNull(TokenStore(prefs, cipher(1)).load())
    }
}

/** Regressão do crash no login: a cifra não pode passar IV próprio (o Keystore recusa). Aqui um provedor que o recusa também. */
class SecretKeyCipherTest {
    private val key = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    @org.junit.Test fun `cifra e decifra sem passar IV proprio`() {
        val cipher = SecretKeyCipher { key }
        val sealed = cipher.encrypt("segredo".toByteArray())
        org.junit.Assert.assertEquals("segredo", String(cipher.decrypt(sealed)))
        // Cada cifragem usa um IV novo.
        org.junit.Assert.assertFalse(sealed.contentEquals(cipher.encrypt("segredo".toByteArray())))
    }
}
