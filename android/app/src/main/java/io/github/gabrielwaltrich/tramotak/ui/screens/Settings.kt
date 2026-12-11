package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import kotlinx.coroutines.launch
import io.github.gabrielwaltrich.tramotak.auth.AuthStatus
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.BuildConfig
import io.github.gabrielwaltrich.tramotak.TramotakApp

@Composable
fun SettingsScreen(app: TramotakApp, modifier: Modifier) {
    val pending by app.repo.pendingSync().collectAsState(0)
    val status by app.auth.status.collectAsState()
    val login = io.github.gabrielwaltrich.tramotak.ui.LocalLogin.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var syncing by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    var result by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<String?>(null) }
    Column(modifier.verticalScroll(rememberScrollState())) {
        ScreenTitle("Ajustes")
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Section("Conta do Google") {
                when (val st = status) {
                    AuthStatus.NotConfigured -> Text("O login ainda não está configurado neste APK. Falta o ID de cliente OAuth do tipo Android (veja android/README.md).", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    AuthStatus.SignedIn -> {
                        Text("Conectado ao Google Drive.")
                        OutlinedButton(onClick = { app.auth.signOut() }) { Text("Sair") }
                    }
                    else -> {
                        if (st is AuthStatus.Failed) Text(st.message, color = MaterialTheme.colorScheme.error)
                        Text("Entre para importar cursos do Drive, assistir em streaming e sincronizar com o computador.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = login) { Text("Entrar com o Google") }
                    }
                }
            }
            Section("Sincronização") {
                var lastAt by remember { mutableStateOf<String?>(null) }
                LaunchedEffect(result, syncing) { lastAt = app.db.sync().kv("sync.lastAt") }
                lastAt?.toLongOrNull()?.let { Text("Última sincronização: " + java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(it * 1000)), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                Text("Também sincroniza sozinho a cada 30 minutos, com rede.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("$pending ${if (pending == 1) "mudança aguardando envio" else "mudanças aguardando envio"}.")
                Button(onClick = {
                    syncing = true; result = null
                    scope.launch {
                        result = try { app.syncNow().let { "Recebidas ${it.pulled}, enviadas ${it.pushed}, ${it.peers} outro(s) aparelho(s)." + it.warnings.joinToString("") { w -> "\n$w" } } }
                        catch (e: Exception) { "Falhou: ${e.message}" }
                        syncing = false
                    }
                }, enabled = status == AuthStatus.SignedIn && !syncing) { Text(if (syncing) "Sincronizando…" else "Sincronizar agora") }
                result?.let { Text(it) }
                Text("Anotações e progresso de cursos do Drive sincronizam com o computador pela pasta do Drive. Flashcards ficam só neste aparelho por enquanto.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Section("Sobre") {
                Text("Tramotak ${BuildConfig.VERSION_NAME}")
                Text("Aparelho: ${app.device.deviceId.take(8)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Código aberto (GPL-3.0). Nenhum dado sai do aparelho, exceto o que você sincroniza pelo seu Drive.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            content()
        }
    }
}
