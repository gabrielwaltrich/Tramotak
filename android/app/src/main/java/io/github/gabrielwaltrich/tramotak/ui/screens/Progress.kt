package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.study.ProgressEngine
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch
import java.time.LocalDate
import kotlin.math.max

@Composable
fun ProgressScreen(app: TramotakApp, nav: Nav) {
    val repo = app.repo
    val scope = rememberCoroutineScope()
    val sessions by repo.allSessions().collectAsState(emptyList())
    val courses by repo.courses.collectAsState(emptyList())
    val counts by repo.lessonCounts().collectAsState(emptyList())
    val done by repo.allCompleted().collectAsState(emptyList())
    val goalRaw by app.db.sync().kvFlow("study.dailyGoalMin").collectAsState(null)
    val goalMin = (goalRaw?.toIntOrNull() ?: 30).coerceIn(5, 480)
    var editingGoal by remember { mutableStateOf(false) }

    val today = remember { LocalDate.now() }
    val byDay = remember(sessions) { ProgressEngine.secondsByDay(sessions) }
    val todaySec = byDay[ProgressEngine.dayKey(today)] ?: 0
    val todayMin = todaySec / 60
    val streak = remember(byDay, today) { ProgressEngine.computeStreak(byDay, today) }
    val last30 = remember(byDay, today) { ProgressEngine.lastDays(byDay, 30, today) }
    val heatmap = remember(byDay, today) { ProgressEngine.heatmapWeeks(byDay, 16, today) }
    val total30Min = remember(last30) { last30.sumOf { it.seconds } / 60 }
    val bySource = remember(sessions) {
        sessions.groupBy { it.source }.mapValues { (_, list) -> list.sumOf { it.seconds } / 60 }
    }
    val primary = MaterialTheme.colorScheme.primary
    val surfaceVar = MaterialTheme.colorScheme.surfaceVariant
    val onVar = MaterialTheme.colorScheme.onSurfaceVariant

    Scaffold(topBar = { BackBar("Progresso", nav) }) { inner ->
        LazyColumn(Modifier.padding(inner), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Meta de hoje", style = MaterialTheme.typography.titleMedium)
                            OutlinedButton(onClick = { editingGoal = true }) { Text("$goalMin min/dia") }
                        }
                        Text("$todayMin de $goalMin min", style = MaterialTheme.typography.headlineSmall)
                        LinearProgressIndicator(progress = { (todayMin.toFloat() / goalMin).coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Sequência: ${streak.current} dia(s)" + if (!streak.todayDone && streak.current > 0) " (estude hoje!)" else "", color = primary)
                            Text("Melhor: ${streak.best} dia(s)", color = onVar)
                        }
                    }
                }
            }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Mapa de atividade (16 semanas)", style = MaterialTheme.typography.titleMedium)
                        Row(
                            Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            heatmap.forEach { week ->
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    week.forEach { day ->
                                        val lvl = ProgressEngine.intensityLevel(day.minutes, goalMin)
                                        val color = when (lvl) {
                                            0 -> surfaceVar
                                            1 -> primary.copy(alpha = 0.25f)
                                            2 -> primary.copy(alpha = 0.50f)
                                            3 -> primary.copy(alpha = 0.75f)
                                            else -> primary
                                        }
                                        Box(Modifier.size(14.dp).clip(RoundedCornerShape(3.dp)).background(color))
                                    }
                                }
                            }
                        }
                        Text("Total nos últimos 30 dias: $total30Min min", style = MaterialTheme.typography.labelMedium, color = onVar)
                    }
                }
            }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Últimos 30 dias (min vs meta)", style = MaterialTheme.typography.titleMedium)
                        val maxVal = max(goalMin, last30.maxOfOrNull { it.minutes } ?: 1).toFloat()
                        Canvas(Modifier.fillMaxWidth().height(120.dp)) {
                            val barGap = 3.dp.toPx()
                            val barW = ((size.width - barGap * (last30.size - 1)) / last30.size).coerceAtLeast(2f)
                            val goalY = size.height * (1f - (goalMin / maxVal).coerceIn(0f, 1f))
                            drawLine(
                                color = onVar.copy(alpha = 0.6f),
                                start = Offset(0f, goalY),
                                end = Offset(size.width, goalY),
                                strokeWidth = 1.5.dp.toPx(),
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f)),
                            )
                            last30.forEachIndexed { idx, pt ->
                                val h = (pt.minutes / maxVal).coerceIn(0f, 1f) * size.height
                                val x = idx * (barW + barGap)
                                drawRect(
                                    color = if (pt.minutes >= goalMin) primary else primary.copy(alpha = 0.45f),
                                    topLeft = Offset(x, size.height - h),
                                    size = Size(barW, h.coerceAtLeast(if (pt.seconds > 0) 2f else 0f)),
                                )
                            }
                        }
                    }
                }
            }
            if (bySource.isNotEmpty()) item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Por atividade", style = MaterialTheme.typography.titleMedium)
                        val labels = mapOf("video" to "Aulas em vídeo", "flashcards" to "Flashcards", "pomodoro" to "Pomodoro (foco)", "pdf" to "Leitura de PDF", "questions" to "Simulados")
                        bySource.forEach { (src, mins) ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(labels[src] ?: src, color = onVar)
                                Text("$mins min")
                            }
                        }
                    }
                }
            }
            if (courses.isNotEmpty()) {
                item { Text("Progresso por curso", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp)) }
                items(courses, key = { it.rootId }) { c ->
                    val total = counts.firstOrNull { it.courseId == c.rootId }?.n ?: 0
                    val fin = done.count { it.courseId == c.rootId }
                    val pct = if (total == 0) 0f else fin.toFloat() / total
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(c.title, style = MaterialTheme.typography.titleSmall)
                            LinearProgressIndicator(progress = { pct }, Modifier.fillMaxWidth())
                            Text("$fin de $total aulas · ${(pct * 100).toInt()}%", style = MaterialTheme.typography.labelSmall, color = onVar)
                        }
                    }
                }
            }
        }
    }

    if (editingGoal) {
        var input by remember { mutableStateOf(goalMin.toString()) }
        AlertDialog(
            onDismissRequest = { editingGoal = false },
            title = { Text("Meta diária (minutos)") },
            text = { OutlinedTextField(input, { input = it.filter(Char::isDigit) }, singleLine = true, label = { Text("Minutos por dia (5–480)") }) },
            confirmButton = {
                TextButton(
                    enabled = (input.toIntOrNull() ?: 0) in 5..480,
                    onClick = {
                        scope.launch { app.db.sync().putKv(KvEntity("study.dailyGoalMin", input.toInt().toString())) }
                        editingGoal = false
                    },
                ) { Text("Salvar") }
            },
            dismissButton = { TextButton(onClick = { editingGoal = false }) { Text("Cancelar") } },
        )
    }
}
