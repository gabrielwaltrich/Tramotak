package io.github.gabrielwaltrich.tramotak.auth

import android.content.Context
import android.content.Intent
import android.net.Uri
import io.github.gabrielwaltrich.tramotak.drive.DriveException
import io.github.gabrielwaltrich.tramotak.drive.TokenProvider
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import net.openid.appauth.AuthState
import net.openid.appauth.AuthorizationException
import net.openid.appauth.AuthorizationRequest
import net.openid.appauth.AuthorizationResponse
import net.openid.appauth.AuthorizationService
import net.openid.appauth.AuthorizationServiceConfiguration
import net.openid.appauth.ResponseTypeValues
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Escopos do protocolo (docs/GOOGLE-DRIVE.md): ler as pastas dos outros aparelhos e escrever só na própria. */
const val SCOPE_DRIVE_READONLY = "https://www.googleapis.com/auth/drive.readonly"
const val SCOPE_DRIVE_FILE = "https://www.googleapis.com/auth/drive.file"

object AuthConfig {
    private const val AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
    private const val TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
    val configuration get() = AuthorizationServiceConfiguration(Uri.parse(AUTH_ENDPOINT), Uri.parse(TOKEN_ENDPOINT))

    /** O Google só aceita, para clientes Android, `com.googleusercontent.apps.<id>:/oauth2redirect`. */
    fun redirectScheme(clientId: String) = "com.googleusercontent.apps." + clientId.removeSuffix(".apps.googleusercontent.com")
    fun redirectUri(clientId: String): Uri = Uri.parse("${redirectScheme(clientId)}:/oauth2redirect")
}

sealed interface AuthStatus {
    data object NotConfigured : AuthStatus
    data object SignedOut : AuthStatus
    data object SignedIn : AuthStatus
    data class Failed(val message: String) : AuthStatus
}

/**
 * Login com o Google por OAuth 2.0 + PKCE (AppAuth, navegador do sistema). O estado (com o refresh_token) fica no
 * [TokenStore], cifrado no Keystore. Quem precisa de token chama [freshToken]; ele renova sozinho.
 */
class AuthManager(context: Context, private val clientId: String, private val store: TokenStore) : TokenProvider {
    private val service = AuthorizationService(context.applicationContext)
    private var state: AuthState? = store.load()?.let { runCatching { AuthState.jsonDeserialize(it) }.getOrNull() }
    private val _status = MutableStateFlow(initial())
    val status: StateFlow<AuthStatus> = _status.asStateFlow()

    private fun initial(): AuthStatus = when {
        clientId.isEmpty() -> AuthStatus.NotConfigured
        state?.refreshToken != null -> AuthStatus.SignedIn
        else -> AuthStatus.SignedOut
    }

    val signedIn: Boolean get() = _status.value == AuthStatus.SignedIn

    /** Intent do navegador para o usuário entrar; a tela o dispara e devolve o resultado a [handleResult]. */
    fun loginIntent(): Intent? {
        if (clientId.isEmpty()) return null
        val request = AuthorizationRequest.Builder(AuthConfig.configuration, clientId, ResponseTypeValues.CODE, AuthConfig.redirectUri(clientId))
            .setScopes(SCOPE_DRIVE_READONLY, SCOPE_DRIVE_FILE)
            // `consent`: garante o refresh_token mesmo se o usuário já tinha autorizado antes.
            .setPrompt("consent")
            .build()
        return service.getAuthorizationRequestIntent(request)
    }

    fun handleResult(data: Intent?) {
        if (data == null) { _status.value = AuthStatus.SignedOut; return }
        val response = AuthorizationResponse.fromIntent(data)
        val error = AuthorizationException.fromIntent(data)
        if (response == null) {
            _status.value = if (error?.code == AuthorizationException.GeneralErrors.USER_CANCELED_AUTH_FLOW.code) AuthStatus.SignedOut
            else AuthStatus.Failed(error?.errorDescription ?: error?.error ?: "Não foi possível entrar.")
            return
        }
        val next = AuthState(response, error)
        service.performTokenRequest(response.createTokenExchangeRequest()) { tokenResponse, ex ->
            next.update(tokenResponse, ex)
            if (tokenResponse == null || next.refreshToken == null) {
                _status.value = AuthStatus.Failed(ex?.errorDescription ?: "O Google não devolveu uma conexão duradoura. Tente de novo.")
            } else {
                // Falha ao guardar (Keystore indisponível) não pode derrubar o app: mostra o erro.
                runCatching { store.save(next.jsonSerializeString()) }
                    .onSuccess { state = next; _status.value = AuthStatus.SignedIn }
                    .onFailure { _status.value = AuthStatus.Failed("Não foi possível guardar o login com segurança: ${it.message}") }
            }
        }
    }

    fun signOut() {
        state = null
        store.clear()
        _status.value = initial().let { if (it == AuthStatus.SignedIn) AuthStatus.SignedOut else it }
    }

    override suspend fun token(forceRefresh: Boolean): String = freshToken(forceRefresh)

    suspend fun freshToken(force: Boolean = false): String {
        val s = state ?: throw DriveException("Entre com o Google para continuar.", 401)
        if (force) s.needsTokenRefresh = true
        return suspendCancellableCoroutine { cont ->
            s.performActionWithFreshTokens(service) { accessToken, _, ex ->
                // O estado muda a cada renovação: guarda de volta (o refresh_token pode girar).
                runCatching { store.save(s.jsonSerializeString()) }
                when {
                    accessToken != null -> cont.resume(accessToken)
                    ex?.type == AuthorizationException.TYPE_OAUTH_TOKEN_ERROR && ex.code == AuthorizationException.TokenRequestErrors.INVALID_GRANT.code -> {
                        // Conexão revogada no Google: volta ao estado de "sair".
                        signOut(); cont.resumeWithException(DriveException("A conexão com o Google foi revogada. Entre de novo.", 401))
                    }
                    else -> cont.resumeWithException(DriveException(ex?.errorDescription ?: "Sem conexão com o Google.", 0))
                }
            }
        }
    }
}
