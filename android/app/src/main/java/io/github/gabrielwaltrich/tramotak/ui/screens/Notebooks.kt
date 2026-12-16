package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.NotebookEntity
import io.github.gabrielwaltrich.tramotak.data.NotebookPageEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.notebooks.InkPoint
import io.github.gabrielwaltrich.tramotak.notebooks.InkStroke
import io.github.gabrielwaltrich.tramotak.notebooks.NotebookPdf
import io.github.gabrielwaltrich.tramotak.questions.QuestionEngine
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun NotebooksScreen(app: TramotakApp, nav: Nav) {
    val dao = app.db.notebooks()
    val scope = rememberCoroutineScope()
    val notebooks by dao.notebooks().collectAsState(emptyList())
    var adding by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }

    Scaffold(
        topBar = { BackBar("Cadernos", nav) },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Novo caderno") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            if (notebooks.isEmpty()) Empty("Nenhum caderno ainda. Toque em + para criar um caderno com Markdown, fórmulas e caneta.")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(notebooks, key = { it.id }) { nb ->
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.Notebook(nb.id)) }) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(nb.title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                            IconButton(onClick = {
                                scope.launch { dao.deletePagesOfNotebook(nb.id); dao.deleteNotebookRow(nb.id) }
                            }) { Icon(Icons.Filled.Delete, contentDescription = "Excluir caderno") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Novo caderno") },
        text = { OutlinedTextField(title, { title = it }, singleLine = true, label = { Text("Nome") }) },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = {
                val t = System.currentTimeMillis() / 1000
                scope.launch {
                    val nbId = Repository.newId()
                    dao.putNotebook(NotebookEntity(nbId, title.trim(), t, t))
                    dao.putPage(NotebookPageEntity(Repository.newId(), nbId, "Página 1", "", "[]", 0, t, t))
                }
                title = ""; adding = false
            }) { Text("Criar") }
        },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
}

@Composable
fun NotebookScreen(app: TramotakApp, notebookId: String, nav: Nav) {
    val dao = app.db.notebooks()
    val scope = rememberCoroutineScope()
    val pages by dao.pagesOf(notebookId).collectAsState(emptyList())
    var nb by remember { mutableStateOf<NotebookEntity?>(null) }
    var adding by remember { mutableStateOf(false) }
    var pageTitle by remember { mutableStateOf("") }
    LaunchedEffect(notebookId) { nb = dao.notebook(notebookId) }

    Scaffold(
        topBar = { BackBar(nb?.title ?: "Caderno", nav) },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Nova página") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            if (pages.isEmpty()) Empty("Sem páginas. Toque em + para criar uma.")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(pages, key = { it.id }) { p ->
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.NotebookPage(p.id)) }) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(p.title, style = MaterialTheme.typography.titleSmall)
                                val snippet = p.contentMd.lineSequence().firstOrNull { it.isNotBlank() } ?: "Página em branco"
                                Text(snippet.take(80), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = { scope.launch { dao.deletePage(p.id) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar página") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Nova página") },
        text = { OutlinedTextField(pageTitle, { pageTitle = it }, singleLine = true, label = { Text("Título") }) },
        confirmButton = {
            TextButton(enabled = pageTitle.isNotBlank(), onClick = {
                val t = System.currentTimeMillis() / 1000
                scope.launch {
                    val pid = Repository.newId()
                    dao.putPage(NotebookPageEntity(pid, notebookId, pageTitle.trim(), "", "[]", pages.size, t, t))
                    nav.open(Detail.NotebookPage(pid))
                }
                pageTitle = ""; adding = false
            }) { Text("Criar") }
        },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
}

@Composable
fun NotebookPageScreen(app: TramotakApp, pageId: String, nav: Nav) {
    val dao = app.db.notebooks()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var page by remember { mutableStateOf<NotebookPageEntity?>(null) }
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    val strokes = remember { mutableStateListOf<InkStroke>() }
    var mode by remember { mutableIntStateOf(0) } // 0 = editar, 1 = visualizar, 2 = caneta
    var penColor by remember { mutableStateOf("#1A54C5") }
    var penWidth by remember { mutableStateOf(5f) }
    var activePoints by remember { mutableStateOf<List<InkPoint>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(pageId) {
        val loaded = dao.page(pageId)
        page = loaded
        if (loaded != null) {
            title = loaded.title
            body = loaded.contentMd
            strokes.clear()
            strokes.addAll(NotebookPdf.parseStrokes(loaded.drawingJson))
        }
    }

    fun persist() {
        val cur = page ?: return
        val updated = cur.copy(title = title.ifBlank { cur.title }, contentMd = body, drawingJson = NotebookPdf.encodeStrokes(strokes), updatedAt = System.currentTimeMillis() / 1000)
        page = updated
        scope.launch { dao.putPage(updated) }
    }

    val pdfExport = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
        if (uri != null) scope.launch {
            notice = try {
                val bytes = withContext(Dispatchers.IO) { NotebookPdf.exportPagePdf(title, body, strokes.toList()) }
                withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } }
                "PDF exportado."
            } catch (e: Exception) { "Erro ao exportar PDF: ${e.message}" }
        }
    }

    Scaffold(
        topBar = {
            BackBar(title.ifBlank { "Página" }, nav) {
                IconButton(onClick = { persist(); pdfExport.launch("${title.ifBlank { "pagina" }.replace(Regex("[^a-zA-Z0-9._-]"), "_")}.pdf") }) {
                    Icon(Icons.Filled.PictureAsPdf, contentDescription = "Exportar PDF")
                }
            }
        },
    ) { inner ->
        Column(Modifier.padding(inner).fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = mode == 0, onClick = { mode = 0 }, label = { Text("Markdown") })
                FilterChip(selected = mode == 1, onClick = { persist(); mode = 1 }, label = { Text("Leitura") })
                FilterChip(selected = mode == 2, onClick = { persist(); mode = 2 }, label = { Text("Caneta") })
            }
            notice?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium) }
            when (mode) {
                0 -> {
                    OutlinedTextField(title, { title = it; persist() }, Modifier.fillMaxWidth(), label = { Text("Título") }, singleLine = true)
                    OutlinedTextField(
                        body,
                        { body = it; persist() },
                        Modifier.fillMaxWidth().weight(1f),
                        label = { Text("Texto em Markdown e \$fórmulas\$") },
                    )
                }
                1 -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (line in body.lines()) {
                        val linkMatch = Regex("\\[(.+?)\\]\\(#/lesson/([^?)]+)(?:\\?t=(\\d+(?:\\.\\d+)?))?\\)").find(line)
                        when {
                            linkMatch != null -> {
                                val label = linkMatch.groupValues[1]
                                val raw = linkMatch.groupValues[2].split('|')
                                val ts = linkMatch.groupValues[3].toDoubleOrNull()
                                Text(
                                    "▶ $label",
                                    color = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.clickable {
                                        if (raw.size >= 2) nav.open(Detail.Lesson(raw[0], raw[1], ts))
                                    },
                                )
                            }
                            line.startsWith("# ") -> Text(QuestionEngine.formatMathText(line.removePrefix("# ")), style = MaterialTheme.typography.headlineSmall)
                            line.startsWith("## ") -> Text(QuestionEngine.formatMathText(line.removePrefix("## ")), style = MaterialTheme.typography.titleMedium)
                            else -> Text(QuestionEngine.formatMathText(line))
                        }
                    }
                }
                2 -> {
                    val palette = listOf("#1A54C5", "#E0703B", "#2E9E6B", "#D6558A", "#171717", "#FFFFFF")
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        palette.forEach { hex ->
                            Box(
                                Modifier.size(if (penColor == hex) 30.dp else 24.dp).clip(CircleShape)
                                    .background(Color(android.graphics.Color.parseColor(hex)))
                                    .clickable { penColor = hex },
                            )
                        }
                        IconButton(onClick = { if (strokes.isNotEmpty()) { strokes.removeAt(strokes.lastIndex); persist() } }) {
                            Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = "Desfazer traço")
                        }
                        OutlinedButton(onClick = { strokes.clear(); persist() }) { Text("Limpar") }
                    }
                    Box(Modifier.fillMaxWidth().weight(1f).background(Color(0xFFFBF8F1))) {
                        Canvas(
                            Modifier.fillMaxSize().pointerInput(penColor, penWidth) {
                                detectDragGestures(
                                    onDragStart = { offset ->
                                        val w = size.width.toFloat().coerceAtLeast(1f)
                                        val h = size.height.toFloat().coerceAtLeast(1f)
                                        activePoints = listOf(InkPoint(offset.x / w, offset.y / h, 0.5f))
                                    },
                                    onDrag = { change, _ ->
                                        val w = size.width.toFloat().coerceAtLeast(1f)
                                        val h = size.height.toFloat().coerceAtLeast(1f)
                                        val pressure = change.pressure.takeIf { it > 0f } ?: 0.5f
                                        activePoints = activePoints + InkPoint(change.position.x / w, change.position.y / h, pressure)
                                    },
                                    onDragEnd = {
                                        if (activePoints.size >= 2) {
                                            strokes += InkStroke(penColor, penWidth, activePoints)
                                            persist()
                                        }
                                        activePoints = emptyList()
                                    },
                                    onDragCancel = { activePoints = emptyList() },
                                )
                            },
                        ) {
                            fun drawStroke(s: InkStroke) {
                                if (s.points.size < 2) return
                                val path = Path()
                                path.moveTo(s.points[0].x * size.width, s.points[0].y * size.height)
                                for (pt in s.points.drop(1)) path.lineTo(pt.x * size.width, pt.y * size.height)
                                val avgP = s.points.map { it.pressure }.average().toFloat().coerceIn(0.3f, 1.5f)
                                drawPath(
                                    path,
                                    color = Color(android.graphics.Color.parseColor(s.colorHex)),
                                    style = Stroke(width = s.width * (0.6f + avgP * 0.8f), cap = StrokeCap.Round, join = StrokeJoin.Round),
                                )
                            }
                            strokes.forEach(::drawStroke)
                            if (activePoints.size >= 2) drawStroke(InkStroke(penColor, penWidth, activePoints))
                        }
                    }
                }
            }
        }
    }
}
