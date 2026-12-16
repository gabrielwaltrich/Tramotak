package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.pomodoro.PomodoroEngine
import io.github.gabrielwaltrich.tramotak.study.ProgressEngine
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import io.github.gabrielwaltrich.tramotak.ui.Tab
import java.time.LocalDate
import java.util.Calendar

@Composable
fun HomeScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val last by repo.lastWatched().collectAsState(null)
    val courses by repo.courses.collectAsState(emptyList())
    val done by repo.allCompleted().collectAsState(emptyList())
    val notes by repo.allNotes().collectAsState(emptyList())
    val tasks by app.planner.tasks.collectAsState(emptyList())
    val sessions by repo.allSessions().collectAsState(emptyList())
    val goalRaw by app.db.sync().kvFlow("study.dailyGoalMin").collectAsState(null)
    val goalMin = (goalRaw?.toIntOrNull() ?: 30).coerceIn(5, 480)
    val pomState by app.pomodoro.state.collectAsState()
    val pomRem by app.pomodoro.remainingMs.collectAsState()

    val nowTick = remember { System.currentTimeMillis() / 1000 }
    val due by repo.dueTotal(nowTick).collectAsState(0)
    val fresh by repo.newTotal().collectAsState(0)
    val reviewed by repo.reviewsToday(nowTick).collectAsState(0)

    val today = remember { LocalDate.now() }
    val byDay = remember(sessions) { ProgressEngine.secondsByDay(sessions) }
    val todayMin = (byDay[ProgressEngine.dayKey(today)] ?: 0) / 60
    val streak = remember(byDay, today) { ProgressEngine.computeStreak(byDay, today) }

    var lesson by remember { mutableStateOf<LessonEntity?>(null) }
    var lastCourse by remember { mutableStateOf<CourseEntity?>(null) }
    LaunchedEffect(last) {
        lesson = last?.let { repo.lesson(it.courseId, it.lessonRel) }
        lastCourse = last?.let { repo.course(it.courseId) }
    }
    val greeting = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
        in 5..11 -> "Bom dia"
        in 12..17 -> "Boa tarde"
        else -> "Boa noite"
    }

    LazyColumn(modifier, verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(16.dp)) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(greeting, style = MaterialTheme.typography.headlineMedium)
                OutlinedButton(onClick = { nav.open(Detail.Pomodoro) }) {
                    Icon(Icons.Filled.Timer, contentDescription = "Pomodoro")
                    Text(" " + if (pomState.running) PomodoroEngine.formatTimer(pomRem) else "Foco")
                }
            }
        }
        item {
            Card(
                Modifier.fillMaxWidth().clickable { nav.open(Detail.Progress) },
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Meta de hoje · $todayMin/$goalMin min", style = MaterialTheme.typography.titleSmall)
                        Text("🔥 ${streak.current} dia(s)", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    }
                    LinearProgressIndicator(progress = { (todayMin.toFloat() / goalMin).coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                    Text("Toque para ver mapa de atividade e últimos 30 dias", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        item {
            val p = last
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Continuar assistindo", style = MaterialTheme.typography.titleMedium)
                    if (p == null || lesson == null) {
                        Text("Nada em andamento. Abra um curso para começar.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = { nav.goTab(Tab.Courses) }) { Text("Ver cursos") }
                    } else {
                        lastCourse?.let { Text(it.title, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary) }
                        Text(lesson!!.title, style = MaterialTheme.typography.bodyLarge)
                        val dur = p.durationSec ?: lesson?.durationSec
                        if (dur != null && dur > 0) {
                            LinearProgressIndicator(progress = { (p.positionSec / dur).toFloat().coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                            Text("Parou em ${fmtTime(p.positionSec)} de ${fmtTime(dur)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        } else {
                            Text("Parou em ${fmtTime(p.positionSec)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Button(onClick = { nav.open(Detail.Lesson(p.courseId, p.lessonRel, p.positionSec)) }) { Text("Continuar") }
                    }
                }
            }
        }
        item {
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Flashcards de hoje", style = MaterialTheme.typography.titleMedium)
                    val summary = buildList {
                        if (due > 0) add("$due ${if (due == 1) "vencida" else "vencidas"}")
                        if (fresh > 0) add("$fresh ${if (fresh == 1) "nova" else "novas"}")
                    }.joinToString(" · ").ifEmpty { "Tudo em dia por hoje." }
                    Text(summary)
                    Text("$reviewed revisadas hoje", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = { nav.goTab(Tab.Review) }) { Text("Revisar") }
                }
            }
        }
        item {
            val todayKey = ProgressEngine.dayKey(today)
            val todayTasks = tasks.filter { it.status != "done" && (it.dueDate == null || it.dueDate <= todayKey) }
            Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.Planner()) }, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Planner de hoje", style = MaterialTheme.typography.titleMedium)
                        Text("${todayTasks.size} pendente(s)", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    }
                    if (todayTasks.isEmpty()) Text("Sem tarefas pendentes para hoje. Toque para planejar.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else todayTasks.take(3).forEach { t -> Text("• ${t.title}", maxLines = 1) }
                }
            }
        }
        item {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Stat("Cursos", courses.size, Modifier.weight(1f).fillMaxHeight())
                Stat("Concluídas", done.size, Modifier.weight(1f).fillMaxHeight())
                Stat("Anotações", notes.size, Modifier.weight(1f).fillMaxHeight())
            }
        }
    }
}

@Composable
private fun Stat(label: String, value: Int, modifier: Modifier) {
    Card(modifier) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(value.toString(), style = MaterialTheme.typography.headlineSmall)
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
    }
}
