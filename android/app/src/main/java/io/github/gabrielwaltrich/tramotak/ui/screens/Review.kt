package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.FileUpload
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.AnswerReceipt
import io.github.gabrielwaltrich.tramotak.data.CardEntity
import io.github.gabrielwaltrich.tramotak.data.DeckEntity
import io.github.gabrielwaltrich.tramotak.srs.AnkiCodec
import io.github.gabrielwaltrich.tramotak.srs.Fsrs
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

@Composable
fun ReviewScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val context = LocalContext.current
    val decks by repo.decks.collectAsState(emptyList())
    val nowTick = remember { System.currentTimeMillis() / 1000 }
    val counts by repo.deckCounts(nowTick).collectAsState(emptyList())
    val scope = rememberCoroutineScope()
    var adding by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    val importPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            notice = "Importando baralho…"
            notice = try {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                    ?: throw IllegalStateException("Não foi possível ler o arquivo.")
                val fileName = uri.lastPathSegment?.substringAfterLast('/') ?: "Baralho"
                val parsed = withContext(Dispatchers.IO) {
                    if (fileName.endsWith(".apkg", true) || (bytes.size >= 2 && bytes[0] == 'P'.code.toByte() && bytes[1] == 'K'.code.toByte())) {
                        AnkiCodec.parseApkg(bytes, context.cacheDir, fileName.substringBeforeLast('.'))
                    } else {
                        AnkiCodec.parseText(bytes.decodeToString(), fileName.substringBeforeLast('.'))
                    }
                }
                val r = repo.importParsedDeck(parsed)
                "Importado \"${r.deckTitle}\": ${r.imported} carta(s)" + if (r.skipped > 0) " (${r.skipped} repetidas puladas)." else "."
            } catch (e: Exception) {
                "Erro ao importar: ${e.message}"
            }
        }
    }

    Scaffold(
        modifier = modifier,
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Novo baralho") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            ScreenTitle("Revisar", "Flashcards com repetição espaçada (FSRS-6).")
            Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { importPicker.launch(arrayOf("*/*")) }) {
                    Icon(Icons.Filled.FileUpload, contentDescription = null)
                    Text(" Importar Anki (.apkg / .txt)")
                }
            }
            notice?.let { Text(it, Modifier.padding(16.dp, 8.dp), color = MaterialTheme.colorScheme.primary) }
            if (decks.isEmpty()) Empty("Nenhum baralho ainda. Toque em + para criar um ou importe um pacote do Anki.")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(decks, key = { it.id }) { d ->
                    val c = counts.firstOrNull { it.deckId == d.id }
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.Deck(d.id)) }) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(d.name, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    "${c?.total ?: 0} cartas · ${c?.fresh ?: 0} novas · ${c?.due ?: 0} vencidas · ${(d.retention * 100).roundToInt()}%",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Button(onClick = { nav.open(Detail.Study(d.id)) }, enabled = (c?.fresh ?: 0) + (c?.due ?: 0) > 0) { Text("Estudar") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Novo baralho") },
        text = { OutlinedTextField(name, { name = it }, singleLine = true, label = { Text("Nome") }) },
        confirmButton = { TextButton(enabled = name.isNotBlank(), onClick = { scope.launch { repo.addDeck(name) }; name = ""; adding = false }) { Text("Criar") } },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
}

@Composable
fun DeckScreen(app: TramotakApp, id: String, nav: Nav) {
    val repo = app.repo
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val cards by repo.cards(id).collectAsState(emptyList())
    var deck by remember { mutableStateOf<DeckEntity?>(null) }
    var adding by remember { mutableStateOf(false) }
    var editingCard by remember { mutableStateOf<CardEntity?>(null) }
    var showOptions by remember { mutableStateOf(false) }
    var front by remember { mutableStateOf("") }
    var back by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(id) { deck = app.db.flash().deck(id) }

    val exportApkg = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        if (uri != null) scope.launch {
            notice = try {
                val bytes = withContext(Dispatchers.IO) { repo.exportDeckApkg(id, context.cacheDir, app.device.deviceId, includeSchedule = true) }
                withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } }
                "Baralho exportado em .apkg (com agendamento)."
            } catch (e: Exception) { "Erro ao exportar: ${e.message}" }
        }
    }
    val exportTxt = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) scope.launch {
            notice = try {
                val text = withContext(Dispatchers.IO) { repo.exportDeckText(id) }
                withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) } }
                "Baralho exportado em texto (.txt)."
            } catch (e: Exception) { "Erro ao exportar: ${e.message}" }
        }
    }

    Scaffold(
        topBar = {
            BackBar(deck?.name ?: "Baralho", nav) {
                IconButton(onClick = { showOptions = true }) { Icon(Icons.Filled.Tune, contentDescription = "Opções do baralho") }
                IconButton(onClick = { confirm = true }) { Icon(Icons.Filled.Delete, contentDescription = "Excluir baralho") }
            }
        },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Nova carta") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            Row(Modifier.padding(16.dp, 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { nav.open(Detail.Study(id)) }, enabled = cards.isNotEmpty()) { Text("Estudar agora") }
                OutlinedButton(onClick = { exportApkg.launch("${(deck?.name ?: "baralho").replace(Regex("[^a-zA-Z0-9._-]"), "_")}.apkg") }, enabled = cards.isNotEmpty()) {
                    Icon(Icons.Filled.FileDownload, contentDescription = null)
                    Text(" .apkg")
                }
                OutlinedButton(onClick = { exportTxt.launch("${(deck?.name ?: "baralho").replace(Regex("[^a-zA-Z0-9._-]"), "_")}.txt") }, enabled = cards.isNotEmpty()) {
                    Text(".txt")
                }
            }
            notice?.let { Text(it, Modifier.padding(16.dp, 4.dp), color = MaterialTheme.colorScheme.primary) }
            if (cards.isEmpty()) Empty("Sem cartas. Toque em + para adicionar.")
            LazyColumn(contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 80.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(cards, key = { it.id }) { c ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(c.front, style = MaterialTheme.typography.titleSmall)
                                Text(c.back, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(stateLabel(c), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                    if (c.sourceCourseId != null && c.sourceLessonRel != null) {
                                        Text(
                                            "Abrir aula" + (c.sourceTimestampSec?.let { " · ${fmtTime(it)}" } ?: ""),
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.tertiary,
                                            modifier = Modifier.clickable { nav.open(Detail.Lesson(c.sourceCourseId, c.sourceLessonRel, c.sourceTimestampSec)) },
                                        )
                                    }
                                }
                            }
                            IconButton(onClick = { editingCard = c }) { Icon(Icons.Filled.Edit, contentDescription = "Editar carta") }
                            IconButton(onClick = { scope.launch { repo.deleteCard(c.id) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar carta") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Nova carta") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(front, { front = it }, label = { Text("Frente") }, minLines = 2)
                OutlinedTextField(back, { back = it }, label = { Text("Verso") }, minLines = 2)
            }
        },
        confirmButton = { TextButton(enabled = front.isNotBlank() && back.isNotBlank(), onClick = { scope.launch { repo.addCard(id, front, back) }; front = ""; back = ""; adding = false }) { Text("Adicionar") } },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
    editingCard?.let { c ->
        var ef by remember(c.id) { mutableStateOf(c.front) }
        var eb by remember(c.id) { mutableStateOf(c.back) }
        AlertDialog(
            onDismissRequest = { editingCard = null },
            title = { Text("Editar carta") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(ef, { ef = it }, label = { Text("Frente") }, minLines = 2)
                    OutlinedTextField(eb, { eb = it }, label = { Text("Verso") }, minLines = 2)
                }
            },
            confirmButton = { TextButton(enabled = ef.isNotBlank() && eb.isNotBlank(), onClick = { scope.launch { repo.editCard(c.id, ef, eb) }; editingCard = null }) { Text("Salvar") } },
            dismissButton = { TextButton(onClick = { editingCard = null }) { Text("Cancelar") } },
        )
    }
    if (showOptions && deck != null) {
        DeckOptionsDialog(
            deck = deck!!,
            onDismiss = { showOptions = false },
            onSave = { title, ret, newDay, revDay, learnSteps, relearnSteps, maxIvl ->
                scope.launch {
                    deck = repo.updateDeck(id, title, ret, newDay, revDay, learnSteps, relearnSteps, maxIvl)
                    notice = "Opções do baralho salvas."
                }
                showOptions = false
            },
        )
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Excluir este baralho?") },
        text = { Text("As cartas e o histórico de revisões dele serão apagados deste aparelho.") },
        confirmButton = { TextButton(onClick = { confirm = false; scope.launch { repo.deleteDeck(id); nav.back() } }) { Text("Excluir") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text("Cancelar") } },
    )
}

@Composable
private fun DeckOptionsDialog(
    deck: DeckEntity,
    onDismiss: () -> Unit,
    onSave: (String, Double, Int, Int, List<Double>, List<Double>, Int) -> Unit,
) {
    var title by remember(deck.id) { mutableStateOf(deck.name) }
    var retention by remember(deck.id) { mutableFloatStateOf(deck.retention.toFloat()) }
    var newDay by remember(deck.id) { mutableStateOf(deck.newPerDay.toString()) }
    var revDay by remember(deck.id) { mutableStateOf(deck.reviewsPerDay.toString()) }
    var learn by remember(deck.id) { mutableStateOf(deck.learningStepsMin) }
    var relearn by remember(deck.id) { mutableStateOf(deck.relearningStepsMin) }
    var maxIvl by remember(deck.id) { mutableStateOf(deck.maxIntervalDays.toString()) }
    val learnParsed = AnkiCodec.parseSteps(learn)
    val relearnParsed = AnkiCodec.parseSteps(relearn)
    val valid = title.isNotBlank() && learnParsed != null && relearnParsed != null &&
        (newDay.toIntOrNull() ?: -1) >= 0 && (revDay.toIntOrNull() ?: -1) >= 0 && (maxIvl.toIntOrNull() ?: 0) >= 1

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Opções do baralho") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(title, { title = it }, label = { Text("Nome") }, singleLine = true)
                Text("Retenção desejada: ${(retention * 100).roundToInt()}%", style = MaterialTheme.typography.labelMedium)
                Slider(value = retention, onValueChange = { retention = (it * 100).roundToInt() / 100f }, valueRange = 0.70f..0.97f)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(newDay, { newDay = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Novas/dia") }, singleLine = true)
                    OutlinedTextField(revDay, { revDay = it.filter(Char::isDigit) }, Modifier.weight(1f), label = { Text("Revisões/dia") }, singleLine = true)
                }
                OutlinedTextField(learn, { learn = it }, label = { Text("Etapas aprendizado (min)") }, isError = learnParsed == null, singleLine = true, placeholder = { Text("1, 10") })
                OutlinedTextField(relearn, { relearn = it }, label = { Text("Etapas reaprendizado (min)") }, isError = relearnParsed == null, singleLine = true, placeholder = { Text("10") })
                OutlinedTextField(maxIvl, { maxIvl = it.filter(Char::isDigit) }, label = { Text("Intervalo máximo (dias)") }, singleLine = true)
            }
        },
        confirmButton = {
            TextButton(
                enabled = valid,
                onClick = { onSave(title, retention.toDouble(), newDay.toInt(), revDay.toInt(), learnParsed!!, relearnParsed!!, maxIvl.toInt()) },
            ) { Text("Salvar") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

private fun stateLabel(c: CardEntity) = when (c.state) {
    "new" -> "Nova"
    "learning" -> "Aprendendo"
    "relearning" -> "Reaprendendo"
    else -> "Revisão em ${c.intervalDays} d"
}

@Composable
fun StudyScreen(app: TramotakApp, deckId: String, nav: Nav) {
    val repo = app.repo
    val scope = rememberCoroutineScope()
    var deck by remember { mutableStateOf<DeckEntity?>(null) }
    val queue = remember { mutableStateListOf<CardEntity>() }
    val history = remember { mutableStateListOf<Triple<AnswerReceipt, Boolean, Int>>() } // receipt, readded, rating
    var loaded by remember { mutableStateOf(false) }
    var revealed by remember { mutableStateOf(false) }
    var answering by remember { mutableStateOf(false) }
    var answered by remember { mutableIntStateOf(0) }
    var again by remember { mutableIntStateOf(0) }
    var dragX by remember { mutableFloatStateOf(0f) }
    var cardShownAtMs by remember { mutableStateOf(System.currentTimeMillis()) }

    LaunchedEffect(deckId) {
        deck = app.db.flash().deck(deckId)
        queue.clear(); queue.addAll(repo.studyQueue(deckId)); loaded = true
        cardShownAtMs = System.currentTimeMillis()
    }

    fun submitAnswer(rating: Int) {
        val card = queue.firstOrNull() ?: return
        val d = deck ?: return
        if (answering) return
        answering = true
        scope.launch {
            val nowSec = System.currentTimeMillis() / 1000
            val durMs = (System.currentTimeMillis() - cardShownAtMs).toInt().coerceIn(0, 60_000)
            val receipt = repo.answerWithReceipt(card, d, rating, durMs)
            if (durMs >= 1000) repo.recordSession((durMs / 1000).coerceAtLeast(1), "flashcards", d.courseId, card.sourceLessonRel)
            queue.removeAt(0)
            answered++
            if (rating == 1) again++
            val readded = receipt.updatedCard.state != "review" && receipt.updatedCard.due - nowSec <= 20 * 60
            if (readded) queue.add(receipt.updatedCard)
            history.add(Triple(receipt, readded, rating))
            revealed = false
            dragX = 0f
            cardShownAtMs = System.currentTimeMillis()
            answering = false
        }
    }

    fun undoLast() {
        val last = history.removeLastOrNull() ?: return
        if (answering) return
        answering = true
        scope.launch {
            val (receipt, readded, rating) = last
            repo.undoAnswer(receipt)
            if (readded && queue.isNotEmpty() && queue.last().id == receipt.updatedCard.id) queue.removeAt(queue.lastIndex)
            queue.add(0, receipt.previousCard)
            answered = (answered - 1).coerceAtLeast(0)
            if (rating == 1) again = (again - 1).coerceAtLeast(0)
            revealed = false
            dragX = 0f
            cardShownAtMs = System.currentTimeMillis()
            answering = false
        }
    }

    Scaffold(
        topBar = {
            BackBar(deck?.name ?: "Estudar", nav) {
                if (history.isNotEmpty()) {
                    IconButton(onClick = { undoLast() }, enabled = !answering) {
                        Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = "Desfazer última resposta")
                    }
                }
            }
        },
    ) { inner ->
        val card = queue.firstOrNull()
        val d = deck
        Column(Modifier.padding(inner).padding(16.dp).fillMaxSize(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (!loaded || d == null) return@Column
            if (card == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Terminou por hoje!", style = MaterialTheme.typography.headlineSmall)
                        Text("$answered respostas · $again erradas", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Button(onClick = nav.back) { Text("Voltar") }
                    }
                }
                return@Column
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("${queue.size} restantes", color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (revealed) Text("Deslize: ← Errei · Bom →", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            val swipeTint = when {
                !revealed -> MaterialTheme.colorScheme.surfaceVariant
                dragX > 90f -> Color(0xFF1E5E3E)
                dragX < -90f -> Color(0xFF6E2424)
                else -> MaterialTheme.colorScheme.surfaceVariant
            }
            Card(
                colors = CardDefaults.cardColors(containerColor = swipeTint),
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .offset { IntOffset(dragX.roundToInt(), 0) }
                    .clickable { if (!revealed) revealed = true }
                    .pointerInput(revealed, card.id) {
                        if (!revealed) return@pointerInput
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                when {
                                    dragX > 140f -> submitAnswer(3)
                                    dragX < -140f -> submitAnswer(1)
                                    else -> dragX = 0f
                                }
                            },
                            onDragCancel = { dragX = 0f },
                            onHorizontalDrag = { _, delta -> dragX = (dragX + delta).coerceIn(-260f, 260f) },
                        )
                    },
            ) {
                Column(Modifier.padding(24.dp).fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(card.front, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                    if (revealed) {
                        Text("", Modifier.padding(8.dp))
                        Text(card.back, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.primary)
                        if (card.sourceCourseId != null && card.sourceLessonRel != null) {
                            TextButton(onClick = { nav.open(Detail.Lesson(card.sourceCourseId, card.sourceLessonRel, card.sourceTimestampSec)) }) {
                                Icon(Icons.Filled.PlayArrow, contentDescription = null)
                                Text("Ver aula de origem")
                            }
                        }
                    }
                }
            }
            if (!revealed) {
                Button(onClick = { revealed = true }, Modifier.fillMaxWidth()) { Text("Mostrar resposta") }
            } else {
                val now = System.currentTimeMillis() / 1000
                val preview = Fsrs.previewIntervals(repo.schedulingOf(card), now, repo.optionsOf(d))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1 to "Errei", 2 to "Difícil", 3 to "Bom", 4 to "Fácil").forEach { (g, label) ->
                        OutlinedButton(
                            onClick = { submitAnswer(g) },
                            enabled = !answering,
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(4.dp, 8.dp),
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(label)
                                Text(Fsrs.formatInterval(preview.getValue(g), now), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}
