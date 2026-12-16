package io.github.gabrielwaltrich.tramotak.ui.screens

import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.NavigateBefore
import androidx.compose.material.icons.automirrored.filled.NavigateNext
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Style
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.PdfHighlightEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.drive.CONTENT_PREFIX
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.roundToInt

private val PDF_HIGHLIGHT_COLORS = listOf("yellow" to 0xFFFACC15, "green" to 0xFF4ADE80, "blue" to 0xFF60A5FA, "pink" to 0xFFF472B6)
private val INVERT_MATRIX = ColorMatrix(
    floatArrayOf(
        -1f, 0f, 0f, 0f, 255f,
        0f, -1f, 0f, 0f, 255f,
        0f, 0f, -1f, 0f, 255f,
        0f, 0f, 0f, 1f, 0f,
    ),
)

/** Leitor nativo de PDF (aulas e anexos PDF): PdfRenderer, zoom, modo escuro, 4 cores de grifo e notas por página (P9). */
@Composable
fun PdfReaderScreen(app: TramotakApp, d: Detail.Pdf, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val highlights by app.db.pdf().highlights(d.course, d.lessonRel, d.assetRel).collectAsState(emptyList())
    val notes by app.repo.notes(d.course, d.lessonRel).collectAsState(emptyList())
    val decks by app.repo.decks.collectAsState(emptyList())

    var pfd by remember { mutableStateOf<ParcelFileDescriptor?>(null) }
    var renderer by remember { mutableStateOf<PdfRenderer?>(null) }
    var pageCount by remember { mutableIntStateOf(0) }
    var pageIndex by remember { mutableIntStateOf((d.startPage - 1).coerceAtLeast(0)) }
    var bitmap by remember { mutableStateOf<Bitmap?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var darkInvert by remember { mutableStateOf(false) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var addingHighlight by remember { mutableStateOf(false) }
    var noteDraft by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(d.course, d.lessonRel, d.assetRel, d.fileId) {
        try {
            val fd = withContext(Dispatchers.IO) {
                when {
                    d.fileId.startsWith(CONTENT_PREFIX) -> context.contentResolver.openFileDescriptor(Uri.parse(d.fileId), "r")
                    File(d.fileId).exists() -> ParcelFileDescriptor.open(File(d.fileId), ParcelFileDescriptor.MODE_READ_ONLY)
                    else -> {
                        val dir = File(context.cacheDir, "pdf-cache").apply { mkdirs() }
                        val target = File(dir, "${d.fileId.replace(Regex("[^a-zA-Z0-9_-]"), "_")}.pdf")
                        if (!target.exists() || target.length() == 0L) {
                            val bytes = app.drive.downloadBytes(d.fileId)
                            target.writeBytes(bytes)
                        }
                        ParcelFileDescriptor.open(target, ParcelFileDescriptor.MODE_READ_ONLY)
                    }
                }
            } ?: throw IllegalStateException("Não foi possível abrir o PDF.")
            val r = PdfRenderer(fd)
            pfd = fd
            renderer = r
            pageCount = r.pageCount
            if (d.assetRel == null && d.startPage <= 1) {
                val saved = app.repo.progress(d.course, d.lessonRel)?.positionSec?.toInt() ?: 1
                pageIndex = (saved - 1).coerceIn(0, (r.pageCount - 1).coerceAtLeast(0))
            }
        } catch (e: Exception) {
            error = "Não foi possível abrir o PDF: ${e.message}"
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { renderer?.close() }
            runCatching { pfd?.close() }
        }
    }

    // Renderiza a página atual em alta resolução e grava progresso (conclui ao chegar à última página).
    LaunchedEffect(renderer, pageIndex) {
        val r = renderer ?: return@LaunchedEffect
        if (pageCount <= 0) return@LaunchedEffect
        val idx = pageIndex.coerceIn(0, pageCount - 1)
        val bmp = withContext(Dispatchers.IO) {
            r.openPage(idx).use { page ->
                val scale = 2
                val out = Bitmap.createBitmap((page.width * scale).coerceAtMost(2048), (page.height * scale).coerceAtMost(2800), Bitmap.Config.ARGB_8888)
                out.eraseColor(android.graphics.Color.WHITE)
                page.render(out, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                out
            }
        }
        bitmap = bmp
        if (d.assetRel == null) {
            app.repo.saveProgress(d.course, d.lessonRel, (idx + 1).toDouble(), pageCount.toDouble())
            if (idx == pageCount - 1) {
                app.repo.setCompleted(d.course, d.lessonRel, true)
                app.planner.syncCompletedPlanTasks(d.course)
            }
        }
    }

    // Registra tempo de leitura a cada 20 s.
    LaunchedEffect(renderer) {
        if (renderer == null) return@LaunchedEffect
        while (true) {
            delay(20_000)
            app.repo.recordSession(20, "pdf", d.course, d.lessonRel)
        }
    }

    val currentPageNum = pageIndex + 1
    val pageHighlights = highlights.filter { it.page == currentPageNum }
    val pageNotes = notes.filter { it.page == currentPageNum && it.asset == d.assetRel }

    Scaffold(
        topBar = {
            BackBar("${d.title} · p. $currentPageNum/${pageCount.coerceAtLeast(1)}", nav) {
                IconButton(onClick = { darkInvert = !darkInvert }) { Icon(Icons.Filled.DarkMode, contentDescription = "Modo escuro no PDF") }
                IconButton(onClick = { addingHighlight = true }) { Icon(Icons.Filled.BookmarkAdd, contentDescription = "Novo grifo na página") }
            }
        },
    ) { inner ->
        LazyColumn(Modifier.padding(inner), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
            notice?.let { item { Text(it, color = MaterialTheme.colorScheme.primary) } }
            item {
                Box(
                    Modifier.fillMaxWidth().height(460.dp).background(if (darkInvert) Color.Black else Color(0xFFE5E5E5))
                        .pointerInput(Unit) { detectTransformGestures { _, _, z, _ -> zoom = (zoom * z).coerceIn(1f, 3.5f) } },
                    contentAlignment = Alignment.Center,
                ) {
                    val b = bitmap
                    if (b != null) {
                        Image(
                            bitmap = b.asImageBitmap(),
                            contentDescription = "Página $currentPageNum",
                            contentScale = ContentScale.Fit,
                            colorFilter = if (darkInvert) ColorFilter.colorMatrix(INVERT_MATRIX) else null,
                            modifier = Modifier.fillMaxSize().graphicsLayer(scaleX = zoom, scaleY = zoom),
                        )
                    } else if (error == null) {
                        Text("Carregando PDF…")
                    }
                }
            }
            if (pageCount > 1) item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(onClick = { if (pageIndex > 0) { pageIndex--; zoom = 1f } }, enabled = pageIndex > 0) {
                        Icon(Icons.AutoMirrored.Filled.NavigateBefore, contentDescription = "Página anterior")
                    }
                    Slider(
                        value = pageIndex.toFloat(),
                        onValueChange = { pageIndex = it.roundToInt().coerceIn(0, pageCount - 1); zoom = 1f },
                        valueRange = 0f..(pageCount - 1).toFloat(),
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = { if (pageIndex < pageCount - 1) { pageIndex++; zoom = 1f } }, enabled = pageIndex < pageCount - 1) {
                        Icon(Icons.AutoMirrored.Filled.NavigateNext, contentDescription = "Próxima página")
                    }
                }
            }
            if (pageHighlights.isNotEmpty()) {
                item { Text("Grifos da página $currentPageNum", style = MaterialTheme.typography.titleSmall) }
                items(pageHighlights, key = { it.id }) { h ->
                    val swatch = PDF_HIGHLIGHT_COLORS.firstOrNull { it.first == h.color }?.second ?: 0xFFFACC15
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(Modifier.size(14.dp).clip(CircleShape).background(Color(swatch)))
                            Text(h.text, Modifier.weight(1f))
                            IconButton(onClick = {
                                scope.launch {
                                    val deckId = decks.firstOrNull()?.id ?: app.repo.addDeck("Flashcards PDF", courseId = d.course).id
                                    app.repo.addCard(deckId, "Sobre o trecho da p. ${h.page}:", h.text, d.course, d.lessonRel, null)
                                    notice = "Flashcard criado a partir do grifo."
                                }
                            }) { Icon(Icons.Filled.Style, contentDescription = "Virar flashcard") }
                            IconButton(onClick = { scope.launch { app.db.pdf().deleteHighlight(h.id) } }) { Icon(Icons.Filled.Delete, contentDescription = "Remover grifo") }
                        }
                    }
                }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Anotar na página $currentPageNum", style = MaterialTheme.typography.titleSmall)
                    OutlinedTextField(noteDraft, { noteDraft = it }, Modifier.fillMaxWidth(), placeholder = { Text("Anotação desta página") }, minLines = 2)
                    Button(
                        enabled = noteDraft.isNotBlank(),
                        onClick = {
                            val txt = noteDraft.trim()
                            scope.launch { app.repo.addNote(d.course, d.lessonRel, null, txt, page = currentPageNum, asset = d.assetRel) }
                            noteDraft = ""
                        },
                    ) { Text("Salvar anotação") }
                }
            }
            items(pageNotes, key = { it.syncId }) { n ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("p. $currentPageNum · ${n.body}", Modifier.weight(1f))
                    IconButton(onClick = { scope.launch { app.repo.deleteNote(n.syncId) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar") }
                }
            }
        }
    }

    if (addingHighlight) {
        var text by remember { mutableStateOf("") }
        var color by remember { mutableStateOf("yellow") }
        AlertDialog(
            onDismissRequest = { addingHighlight = false },
            title = { Text("Grifo na página $currentPageNum") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        PDF_HIGHLIGHT_COLORS.forEach { (id, hex) ->
                            Box(
                                Modifier.size(if (color == id) 32.dp else 24.dp).clip(CircleShape)
                                    .background(Color(hex)).clickable { color = id },
                            )
                        }
                    }
                    OutlinedTextField(text, { text = it }, label = { Text("Trecho ou destaque") }, minLines = 2)
                }
            },
            confirmButton = {
                TextButton(enabled = text.isNotBlank(), onClick = {
                    scope.launch {
                        app.db.pdf().putHighlight(
                            PdfHighlightEntity(Repository.newId(), d.course, d.lessonRel, d.assetRel, currentPageNum, "[]", text.trim(), color, System.currentTimeMillis() / 1000),
                        )
                    }
                    addingHighlight = false
                }) { Text("Grifar") }
            },
            dismissButton = { TextButton(onClick = { addingHighlight = false }) { Text("Cancelar") } },
        )
    }
}
