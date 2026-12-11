package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import io.github.gabrielwaltrich.tramotak.ui.coverColor
import kotlinx.coroutines.launch

@Composable
fun CoursesScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val courses by repo.courses.collectAsState(emptyList())
    val counts by repo.lessonCounts().collectAsState(emptyList())
    val done by repo.allCompleted().collectAsState(emptyList())
    val status by app.auth.status.collectAsState()
    val scope = rememberCoroutineScope()
    val hasDemo = courses.any { it.rootId == io.github.gabrielwaltrich.tramotak.data.DEMO_COURSE }

    Column(modifier) {
        ScreenTitle("Cursos", "Escolha a pasta de um curso no aparelho (ou no Drive).")
        val context = androidx.compose.ui.platform.LocalContext.current
        var importing by remember { mutableStateOf(false) }
        var message by remember { mutableStateOf<String?>(null) }
        val folderPicker = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenDocumentTree()) { uri ->
            if (uri != null) {
                // Mantém o acesso à pasta depois de fechar o app.
                runCatching { context.contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) }
                importing = true; message = "Lendo a pasta…"
                scope.launch {
                    message = try {
                        val source = io.github.gabrielwaltrich.tramotak.drive.LocalSource.open(context.contentResolver, uri)
                        val id = io.github.gabrielwaltrich.tramotak.drive.LocalSource.courseId(uri)
                        repo.importLocal(source, io.github.gabrielwaltrich.tramotak.drive.LocalSource.rootDocumentId(uri), uri.toString(), io.github.gabrielwaltrich.tramotak.drive.LocalSource.folderName(context.contentResolver, uri), id)
                        "Curso importado."
                    } catch (e: Exception) { e.message ?: "Não foi possível importar esta pasta." }
                    importing = false
                }
            }
        }
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { folderPicker.launch(null) }, enabled = !importing) { Text("Importar pasta") }
            OutlinedButton(onClick = { nav.open(Detail.DrivePicker) }, enabled = status == io.github.gabrielwaltrich.tramotak.auth.AuthStatus.SignedIn) { Text("Do Drive") }
            if (!hasDemo) OutlinedButton(onClick = { scope.launch { repo.createDemoCourse() } }) { Text("Curso de exemplo") }
        }
        message?.let { Text(it, Modifier.padding(16.dp, 8.dp), color = MaterialTheme.colorScheme.primary) }
        if (courses.isEmpty()) Empty("Nenhum curso ainda. Toque em Importar pasta e escolha a pasta de um curso (com vídeos, PDFs e legendas), ou crie o curso de exemplo para conhecer o app.")
        LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(courses, key = { it.rootId }) { c ->
                val total = counts.firstOrNull { it.courseId == c.rootId }?.n ?: 0
                val finished = done.count { it.courseId == c.rootId }
                CourseCard(c, finished, total) { nav.open(Detail.Course(c.rootId)) }
            }
        }
    }
}

@Composable
fun CourseCard(c: CourseEntity, finished: Int, total: Int, onClick: () -> Unit) {
    Card(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Box(Modifier.fillMaxWidth().height(96.dp).background(coverColor(c.rootId)), contentAlignment = Alignment.BottomStart) {
            val image = remember(c.coverPath) { c.coverPath?.let { runCatching { android.graphics.BitmapFactory.decodeFile(it)?.asImageBitmap() }.getOrNull() } }
            if (image != null) androidx.compose.foundation.Image(image, contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop, modifier = Modifier.fillMaxSize())
            else Text(c.title.take(2).uppercase(), Modifier.padding(12.dp), style = MaterialTheme.typography.headlineMedium, color = Color.White.copy(alpha = 0.85f))
        }
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(c.title, style = MaterialTheme.typography.titleMedium, maxLines = 2)
            val pct = if (total == 0) 0f else finished.toFloat() / total
            LinearProgressIndicator(progress = { pct }, Modifier.fillMaxWidth())
            Text("$finished de $total aulas · ${(pct * 100).toInt()}%", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
