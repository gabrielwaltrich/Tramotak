package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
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
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import io.github.gabrielwaltrich.tramotak.ui.Tab
import java.util.Calendar

@Composable
fun HomeScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val last by repo.lastWatched().collectAsState(null)
    val courses by repo.courses.collectAsState(emptyList())
    val done by repo.allCompleted().collectAsState(emptyList())
    val notes by repo.allNotes().collectAsState(emptyList())
    val due by repo.dueTotal().collectAsState(0)
    val reviewed by repo.reviewsToday().collectAsState(0)
    var lesson by remember { mutableStateOf<io.github.gabrielwaltrich.tramotak.data.LessonEntity?>(null) }
    LaunchedEffect(last) {
        lesson = last?.let { repo.lesson(it.courseId, it.lessonRel) }
    }
    val greeting = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) { in 5..11 -> "Bom dia"; in 12..17 -> "Boa tarde"; else -> "Boa noite" }

    LazyColumn(modifier, verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
        item { Text(greeting, style = MaterialTheme.typography.headlineMedium) }
        item {
            val p = last
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Continuar assistindo", style = MaterialTheme.typography.titleMedium)
                    if (p == null || lesson == null) {
                        Text("Nada em andamento. Abra um curso para começar.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = { nav.goTab(Tab.Courses) }) { Text("Ver cursos") }
                    } else {
                        Text(lesson!!.title)
                        Text("Parou em ${fmtTime(p.positionSec)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = { nav.open(Detail.Lesson(p.courseId, p.lessonRel, p.positionSec)) }) { Text("Continuar") }
                    }
                }
            }
        }
        item {
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Flashcards de hoje", style = MaterialTheme.typography.titleMedium)
                    Text(if (due == 0) "Nenhuma carta vencida." else "$due ${if (due == 1) "carta vencida" else "cartas vencidas"}.")
                    Text("$reviewed revisadas hoje", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = { nav.goTab(Tab.Review) }) { Text("Revisar") }
                }
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Stat("Cursos", courses.size, Modifier.weight(1f))
                Stat("Aulas concluídas", done.size, Modifier.weight(1f))
                Stat("Anotações", notes.size, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Stat(label: String, value: Int, modifier: Modifier) {
    Card(modifier) {
        Column(Modifier.padding(12.dp)) {
            Text(value.toString(), style = MaterialTheme.typography.headlineSmall)
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
