package io.github.gabrielwaltrich.tramotak.auth

import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class AuthConfigTest {
    @Test fun `esquema de redirecionamento do Google para clientes Android`() {
        assertEquals("com.googleusercontent.apps.123-abc", AuthConfig.redirectScheme("123-abc.apps.googleusercontent.com"))
        assertEquals("com.googleusercontent.apps.123-abc:/oauth2redirect", AuthConfig.redirectUri("123-abc.apps.googleusercontent.com").toString())
    }

    @Test fun `sem cliente OAuth o login fica desligado`() {
        val ctx = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>()
        val store = TokenStore(ctx.getSharedPreferences("t", 0), object : SecretCipher {
            override fun encrypt(plain: ByteArray) = plain
            override fun decrypt(sealed: ByteArray) = sealed
        })
        val auth = AuthManager(ctx, "", store)
        assertEquals(AuthStatus.NotConfigured, auth.status.value)
        assertEquals(null, auth.loginIntent())
    }
}
