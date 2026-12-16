package io.github.gabrielwaltrich.tramotak.ui.screens

import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.BuildConfig
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.auth.AuthStatus
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.drive.DriveBackupEntry
import io.github.gabrielwaltrich.tramotak.notifications.ReminderScheduler
import io.github.gabrielwaltrich.tramotak.ui.AppearanceCatalog
import io.github.gabrielwaltrich.tramotak.ui.LocalLogin
import io.github.gabrielwaltrich.tramotak.updates.UpdateChecker
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(app: TramotakApp, modifier: Modifier) {
    val context = LocalContext.current
    val pending by app.repo.pendingSync().collectAsState(0)
    val status by app.auth.status.collectAsState()
    val appearance by app.appearance.collectAsState()
    val login = LocalLogin.current
    val scope = rememberCoroutineScope()
    var syncing by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<String?>(null) }

    var reminderTime by remember { mutableStateOf("") }
    var wifiOnly by remember { mutableStateOf(true) }
    var offlineBytes by remember { mutableLongStateOf(0L) }
    var backupMsg by remember { mutableStateOf<String?>(null) }
    var backups by remember { mutableStateOf<List<DriveBackupEntry>>(emptyList()) }
    var updateMsg by remember { mutableStateOf<String?>(null) }
    var updateUrl by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        reminderTime = app.db.sync().kv("reminder.reviewTime").orEmpty()
        wifiOnly = app.db.sync().kv("offline.wifiOnly") != "0"
        offlineBytes = app.offline.totalBytes()
    }

    Column(modifier.verticalScroll(rememberScrollState())) {
        ScreenTitle("Ajustes")
        Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Section("Aparência") {
                Text("Estilos prontos", style = MaterialTheme.typography.labelMedium)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AppearanceCatalog.PRESETS.forEach { p ->
                        FilterChip(
                            selected = appearance.theme == p.values.theme && appearance.accent == p.values.accent && !appearance.dynamicColor,
                            onClick = { app.updateAppearance(p.values) },
                            label = { Text(p.label) },
                        )
                    }
                }
                Text("Tema", style = MaterialTheme.typography.labelMedium)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AppearanceCatalog.THEMES.forEach { t ->
                        FilterChip(selected = appearance.theme == t.id, onClick = { app.updateAppearance(appearance.copy(theme = t.id)) }, label = { Text(t.label) })
                    }
                }
                Text("Cor de destaque", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    AppearanceCatalog.ACCENTS.forEach { a ->
                        Box(
                            Modifier.size(if (appearance.accent == a.id) 30.dp else 22.dp).clip(CircleShape)
                                .background(Color(a.darkHex))
                                .clickable { app.updateAppearance(appearance.copy(accent = a.id, dynamicColor = false)) },
                        )
                    }
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Cores dinâmicas (Material You)")
                        Switch(checked = appearance.dynamicColor, onCheckedChange = { app.updateAppearance(appearance.copy(dynamicColor = it)) })
                    }
                }
                Text("Tamanho da letra", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("compact" to "Compacta", "normal" to "Padrão", "large" to "Grande").forEach { (id, lbl) ->
                        FilterChip(selected = appearance.density == id, onClick = { app.updateAppearance(appearance.copy(density = id)) }, label = { Text(lbl) })
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Fonte com serifa (leitura)")
                    Switch(checked = appearance.font == "serif", onCheckedChange = { app.updateAppearance(appearance.copy(font = if (it) "serif" else "sans")) })
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Reduzir animações")
                    Switch(checked = appearance.reduceMotion, onCheckedChange = { app.updateAppearance(appearance.copy(reduceMotion = it)) })
                }
            }

            Section("Lembretes diários") {
                OutlinedTextField(reminderTime, { reminderTime = it }, Modifier.fillMaxWidth(), label = { Text("Revisão de flashcards (HH:mm, vazio = desligado)") }, singleLine = true, placeholder = { Text("20:00") })
                Button(onClick = {
                    val v = reminderTime.trim()
                    scope.launch { app.db.sync().putKv(KvEntity("reminder.reviewTime", v)) }
                    ReminderScheduler.scheduleDailyReview(context, v.takeIf { it.isNotEmpty() })
                    result = if (v.isEmpty()) "Lembrete diário desligado." else "Lembrete diário agendado para $v."
                }) { Text("Salvar lembrete") }
            }

            Section("Modo offline (aulas do Drive)") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Baixar somente no Wi-Fi")
                    Switch(checked = wifiOnly, onCheckedChange = {
                        wifiOnly = it
                        scope.launch { app.db.sync().putKv(KvEntity("offline.wifiOnly", if (it) "1" else "0")) }
                    })
                }
                Text("Espaço usado: ${"%.1f".format(offlineBytes / (1024.0 * 1024.0))} MB", color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedButton(enabled = offlineBytes > 0L, onClick = {
                    scope.launch {
                        app.offline.clearAll()
                        offlineBytes = 0L
                        result = "Cache offline limpo."
                    }
                }) { Text("Apagar downloads offline") }
            }

            Section("Conta do Google") {
                when (val st = status) {
                    AuthStatus.NotConfigured -> Text(
                        "O login ainda não está configurado neste APK. Falta o ID de cliente OAuth do tipo Android (veja android/README.md).",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    AuthStatus.SignedIn -> {
                        Text("Conectado ao Google Drive.")
                        OutlinedButton(onClick = {
                            app.auth.signOut()
                            scope.launch {
                                app.db.sync().deleteKv("sync.driveFolder")
                                result = "Sessão encerrada e tokens removidos deste aparelho."
                            }
                        }) { Text("Sair") }
                    }
                    else -> {
                        if (st is AuthStatus.Failed) {
                            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
                                Text("Não foi possível conectar: ${st.message}", Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onErrorContainer)
                            }
                        }
                        Text("Entre para importar cursos do Drive, assistir em streaming, fazer backup e sincronizar com o computador.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = login) { Text("Entrar com o Google") }
                    }
                }
            }

            Section("Sincronização") {
                var lastAt by remember { mutableStateOf<String?>(null) }
                LaunchedEffect(result, syncing) { lastAt = app.db.sync().kv("sync.lastAt") }
                lastAt?.toLongOrNull()?.let {
                    Text(
                        "Última sincronização: " + java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(it * 1000)),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text("Sincroniza anotações, progresso, flashcards, revisões e sessões de estudo (também a cada 30 min em segundo plano).", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("$pending ${if (pending == 1) "mudança aguardando envio" else "mudanças aguardando envio"}.")
                Button(
                    onClick = {
                        syncing = true; result = null
                        scope.launch {
                            result = try {
                                app.syncNow().let {
                                    "Recebidas ${it.pulled}, enviadas ${it.pushed}, ${it.peers} outro(s) aparelho(s)." +
                                        it.warnings.joinToString("") { w -> "\n$w" }
                                }
                            } catch (e: Exception) { "Falhou: ${e.message}" }
                            syncing = false
                        }
                    },
                    enabled = status == AuthStatus.SignedIn && !syncing,
                ) { Text(if (syncing) "Sincronizando…" else "Sincronizar agora") }
                result?.let { Text(it) }
            }

            Section("Backup no Google Drive") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = status == AuthStatus.SignedIn, onClick = {
                        backupMsg = "Enviando backup…"
                        scope.launch {
                            backupMsg = try { "Backup enviado: ${app.driveBackup.backupNow()}" } catch (e: Exception) { "Falhou: ${e.message}" }
                        }
                    }) { Text("Fazer backup agora") }
                    OutlinedButton(enabled = status == AuthStatus.SignedIn, onClick = {
                        backupMsg = "Listando backups…"
                        scope.launch {
                            try {
                                backups = app.driveBackup.listBackups()
                                backupMsg = if (backups.isEmpty()) "Nenhum backup encontrado." else "${backups.size} backup(s) encontrados."
                            } catch (e: Exception) { backupMsg = "Falhou: ${e.message}" }
                        }
                    }) { Text("Listar") }
                }
                backupMsg?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                backups.take(5).forEach { b ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(b.name, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                        OutlinedButton(onClick = {
                            scope.launch {
                                backupMsg = try {
                                    app.driveBackup.restoreBackup(b.id)
                                    "Backup restaurado! Feche e abra o app novamente."
                                } catch (e: Exception) { "Erro ao restaurar: ${e.message}" }
                            }
                        }) { Text("Restaurar") }
                    }
                }
            }

            Section("Sobre") {
                Text("Tramotak ${BuildConfig.VERSION_NAME}")
                Text("Aparelho: ${app.device.deviceId.take(8)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Código aberto (GPL-3.0). Sem telemetria; chaves de IA ficam só no Keystore deste aparelho.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        updateMsg = "Verificando…"
                        scope.launch {
                            try {
                                val r = UpdateChecker.check(BuildConfig.VERSION_NAME)
                                updateMsg = if (r.isNewer) "Nova versão disponível: ${r.tag}" else "Você já está na versão mais recente (${r.tag})."
                                updateUrl = if (r.isNewer) r.url else null
                            } catch (e: Exception) { updateMsg = e.message }
                        }
                    }) { Text("Verificar atualizações") }
                    updateUrl?.let { url ->
                        Button(onClick = { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }) { Text("Baixar") }
                    }
                }
                updateMsg?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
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
