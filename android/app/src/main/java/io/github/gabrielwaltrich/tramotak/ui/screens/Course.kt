package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.ModuleEntity
import io.github.gabrielwaltrich.tramotak.data.ProgressEntity
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch

@Composable
fun CourseScreen(app: TramotakApp, id: String, nav: Nav) {
    val repo = app.repo
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var modules by remember { mutableStateOf(listOf<ModuleEntity>()) }
    var lessons by remember { mutableStateOf(listOf<LessonEntity>()) }
    var query by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    var alsoOthers by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var cover by remember { mutableStateOf<String?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            try { Covers.delete(repo.setCover(id, Covers.save(context, uri, id))); message = "Capa atualizada." }
            catch (e: Exception) { message = e.message ?: "Não foi possível usar esta imagem." }
        }
    }
    val progress by repo.progressOf(id).collectAsState(emptyList())
    val progressByRel = remember(progress) { progress.associateBy { it.lessonRel } }

    LaunchedEffect(id) {
        val c = repo.course(id)
        title = c?.title ?: ""
        cover = c?.coverPath
        modules = repo.modules(id)
        lessons = repo.lessons(id)
        repo.touchCourse(id)
    }

    val filteredLessons = remember(lessons, query) {
        if (query.isBlank()) lessons else lessons.filter { it.title.contains(query, ignoreCase = true) }
    }
    val byModule = remember(filteredLessons) { filteredLessons.groupBy { it.moduleId } }

    Scaffold(topBar = {
        BackBar(title, nav) {
            IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, contentDescription = "Mais opções") }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text("Plano de estudos…") }, onClick = { menu = false; nav.open(Detail.Planner(id)) })
                DropdownMenuItem(text = { Text("Escolher capa…") }, onClick = { menu = false; picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) })
                if (cover != null) DropdownMenuItem(text = { Text("Remover capa") }, onClick = { menu = false; scope.launch { Covers.delete(repo.setCover(id, null)); cover = null; message = "Capa removida." } })
                if (io.github.gabrielwaltrich.tramotak.drive.isLocalRoot(id)) DropdownMenuItem(text = { Text("Revalidar pasta") }, onClick = {
                    menu = false; message = "Lendo a pasta…"
                    scope.launch {
                        message = try {
                            repo.revalidateLocal(id) { tree ->
                                val uri = android.net.Uri.parse(tree)
                                io.github.gabrielwaltrich.tramotak.drive.LocalSource.open(context.contentResolver, uri) to io.github.gabrielwaltrich.tramotak.drive.LocalSource.rootDocumentId(uri)
                            }.also { modules = repo.modules(id); lessons = repo.lessons(id) }
                        } catch (e: Exception) { e.message ?: "Falhou." }
                    }
                })
                if (id.startsWith(io.github.gabrielwaltrich.tramotak.data.DRIVE_ROOT_PREFIX)) DropdownMenuItem(text = { Text("Revalidar pasta") }, onClick = {
                    menu = false; message = "Lendo a pasta no Drive…"
                    scope.launch {
                        message = try { repo.revalidate(app.drive, id).also { modules = repo.modules(id); lessons = repo.lessons(id) } } catch (e: Exception) { e.message ?: "Falhou." }
                    }
                })
                DropdownMenuItem(text = { Text("Excluir curso") }, leadingIcon = { Icon(Icons.Filled.Delete, null) }, onClick = { menu = false; confirm = true })
            }
        }
    }) { inner ->
        LazyColumn(Modifier.padding(inner)) {
            if (lessons.size > 12) item(key = "__search__") {
                OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(16.dp, 8.dp), placeholder = { Text("Filtrar aulas") }, singleLine = true)
            }
            message?.let { m -> item(key = "__msg__") { Text(m, Modifier.padding(16.dp, 8.dp), color = MaterialTheme.colorScheme.primary) } }
            byModule[null]?.let { loose ->
                items(loose, key = { it.relPath }) { LessonRow(it, progressByRel[it.relPath], id, nav) }
            }
            for (m in modules) {
                val ls = byModule[m.id].orEmpty()
                if (ls.isEmpty()) continue
                item(key = "mod-${m.id}") {
                    Text(m.title, Modifier.padding(16.dp, 16.dp, 16.dp, 4.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                }
                items(ls, key = { it.relPath }) { LessonRow(it, progressByRel[it.relPath], id, nav) }
            }
        }
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Excluir este curso?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Tira o curso, o progresso e as anotações deste aparelho. Os arquivos originais não são tocados.")
                if (id.startsWith(io.github.gabrielwaltrich.tramotak.data.DRIVE_ROOT_PREFIX)) Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(alsoOthers, { alsoOthers = it })
                    Text("Apagar também as anotações nos outros aparelhos")
                }
            }
        },
        confirmButton = { TextButton(onClick = { confirm = false; scope.launch { Covers.delete(cover); repo.deleteCourse(id, alsoOthers); nav.back() } }) { Text("Excluir") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text("Cancelar") } },
    )
}

@Composable
private fun LessonRow(l: LessonEntity, p: ProgressEntity?, course: String, nav: Nav) {
    Row(
        Modifier.fillMaxWidth().clickable { nav.open(Detail.Lesson(course, l.relPath, p?.positionSec)) }.padding(16.dp, 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (p?.completedAt != null) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
            contentDescription = if (p?.completedAt != null) "Concluída" else "Não concluída",
            tint = if (p?.completedAt != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Column(Modifier.weight(1f)) {
            Text(l.title)
            if (l.kind != "video") Text(if (l.kind == "document") "Documento" else "Texto", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (p != null && p.positionSec > 1 && p.completedAt == null) Text("Parou em ${fmtTime(p.positionSec)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (p?.favorite == true) Icon(Icons.Filled.Star, contentDescription = "Favorita", tint = MaterialTheme.colorScheme.primary)
    }
}
