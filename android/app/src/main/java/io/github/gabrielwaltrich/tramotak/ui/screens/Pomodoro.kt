package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.pomodoro.PomodoroEngine
import io.github.gabrielwaltrich.tramotak.ui.Nav

@Composable
fun PomodoroScreen(app: TramotakApp, nav: Nav) {
    val ctrl = app.pomodoro
    val state by ctrl.state.collectAsState()
    val settings by ctrl.settings.collectAsState()
    val remMs by ctrl.remainingMs.collectAsState()

    var focusStr by remember(settings.focusMinutes) { mutableStateOf(settings.focusMinutes.toString()) }
    var shortStr by remember(settings.shortBreakMinutes) { mutableStateOf(settings.shortBreakMinutes.toString()) }
    var longStr by remember(settings.longBreakMinutes) { mutableStateOf(settings.longBreakMinutes.toString()) }
    var everyStr by remember(settings.longBreakEvery) { mutableStateOf(settings.longBreakEvery.toString()) }

    Scaffold(topBar = { BackBar("Pomodoro · Modo foco", nav) }) { inner ->
        Column(
            Modifier.padding(inner).padding(16.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(24.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(state.phaseEnum.label, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                    Text(PomodoroEngine.formatTimer(remMs), style = MaterialTheme.typography.displayLarge)
                    Text(
                        "Ciclo ${state.cycle}/${settings.longBreakEvery} · ${state.todayBlocks} bloco(s) hoje",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (state.running) Button(onClick = { ctrl.pause() }) { Text("Pausar") }
                        else Button(onClick = { ctrl.start() }) { Text("Começar") }
                        OutlinedButton(onClick = { ctrl.skip() }) { Text("Pular") }
                        OutlinedButton(onClick = { ctrl.reset() }) { Text("Recomeçar") }
                    }
                    Text(
                        "O tempo de foco entra na sua meta diária sem duplicar o tempo já medido em vídeo, PDF ou flashcards.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Configurações", style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(focusStr, { focusStr = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Foco (min)") }, singleLine = true)
                        OutlinedTextField(shortStr, { shortStr = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Pausa curta") }, singleLine = true)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(longStr, { longStr = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Pausa longa") }, singleLine = true)
                        OutlinedTextField(everyStr, { everyStr = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Longa a cada") }, singleLine = true)
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Iniciar pausas automaticamente")
                        Switch(checked = settings.autoStartBreaks, onCheckedChange = { ctrl.updateSettings(settings.copy(autoStartBreaks = it)) })
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Iniciar foco automaticamente")
                        Switch(checked = settings.autoStartFocus, onCheckedChange = { ctrl.updateSettings(settings.copy(autoStartFocus = it)) })
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Notificação persistente e avisos")
                        Switch(checked = settings.notify, onCheckedChange = { ctrl.updateSettings(settings.copy(notify = it)) })
                    }
                    Button(
                        onClick = {
                            ctrl.updateSettings(
                                settings.copy(
                                    focusMinutes = focusStr.toIntOrNull() ?: settings.focusMinutes,
                                    shortBreakMinutes = shortStr.toIntOrNull() ?: settings.shortBreakMinutes,
                                    longBreakMinutes = longStr.toIntOrNull() ?: settings.longBreakMinutes,
                                    longBreakEvery = everyStr.toIntOrNull() ?: settings.longBreakEvery,
                                ),
                            )
                        },
                    ) { Text("Aplicar tempos") }
                }
            }
        }
    }
}
