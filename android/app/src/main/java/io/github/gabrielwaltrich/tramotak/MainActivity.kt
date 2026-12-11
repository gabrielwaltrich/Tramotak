package io.github.gabrielwaltrich.tramotak

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.launch
import io.github.gabrielwaltrich.tramotak.ui.LocalLogin
import io.github.gabrielwaltrich.tramotak.ui.TramotakApp as AppRoot
import io.github.gabrielwaltrich.tramotak.ui.TramotakTheme

class MainActivity : ComponentActivity() {
    private val login = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        (application as TramotakApp).auth.handleResult(result.data)
    }

    override fun onStart() {
        super.onStart()
        // Ao abrir o app, puxa o que mudou nos outros aparelhos (em segundo plano; falha de rede é ignorada).
        val app = application as TramotakApp
        if (app.auth.signedIn) app.appScope.launch { runCatching { app.syncNow() } }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as TramotakApp
        setContent {
            TramotakTheme {
                androidx.compose.runtime.CompositionLocalProvider(LocalLogin provides { app.auth.loginIntent()?.let { login.launch(it) } }) {
                    AppRoot(app)
                }
            }
        }
    }
}
