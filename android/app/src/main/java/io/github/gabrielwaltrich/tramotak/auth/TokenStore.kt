package io.github.gabrielwaltrich.tramotak.auth

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Cifra/decifra bytes. Em produção é [KeystoreCipher]; nos testes (sem Keystore) uma chave em memória. */
interface SecretCipher {
    fun encrypt(plain: ByteArray): ByteArray
    fun decrypt(sealed: ByteArray): ByteArray
}

/** AES-256-GCM com chave no Android Keystore (não exportável): o texto cifrado salvo em disco não serve fora do aparelho. */
class SecretKeyCipher(private val key: () -> SecretKey) : SecretCipher {
    override fun encrypt(plain: ByteArray): ByteArray {
        // O Keystore exige gerar o próprio IV (chave com cifragem aleatória): passar um IV nosso lança
        // InvalidAlgorithmParameterException. Lemos o que ele escolheu e o guardamos na frente do texto cifrado.
        val c = Cipher.getInstance(TRANSFORM).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val iv = c.iv
        check(iv.size == IV_BYTES) { "IV inesperado" }
        return iv + c.doFinal(plain)
    }

    override fun decrypt(sealed: ByteArray): ByteArray {
        require(sealed.size > IV_BYTES) { "dado cifrado inválido" }
        val c = Cipher.getInstance(TRANSFORM).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, sealed.copyOfRange(0, IV_BYTES))) }
        return c.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    }

    private companion object {
        const val TRANSFORM = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}

object KeystoreCipher {
    private const val PROVIDER = "AndroidKeyStore"

    fun create(alias: String = "tramotak.tokens"): SecretCipher = SecretKeyCipher {
        val ks = KeyStore.getInstance(PROVIDER).apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).run {
            init(
                KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            generateKey()
        }
    }
}

/**
 * Guarda o estado de autenticação (o `AuthState` do AppAuth, que contém o refresh_token) cifrado.
 * Nunca fica em texto claro nas `SharedPreferences` (issue 011).
 */
class TokenStore(private val prefs: SharedPreferences, private val cipher: SecretCipher) {
    fun save(authStateJson: String) {
        val sealed = Base64.encodeToString(cipher.encrypt(authStateJson.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
        prefs.edit().putString(KEY, sealed).apply()
    }

    /** `null` se não há login salvo ou se o dado não pôde ser decifrado (chave perdida): o usuário entra de novo. */
    fun load(): String? {
        val sealed = prefs.getString(KEY, null) ?: return null
        return runCatching { String(cipher.decrypt(Base64.decode(sealed, Base64.NO_WRAP)), Charsets.UTF_8) }.getOrNull()
    }

    fun clear() {
        prefs.edit().remove(KEY).apply()
    }

    private companion object {
        const val KEY = "auth_state"
    }
}
