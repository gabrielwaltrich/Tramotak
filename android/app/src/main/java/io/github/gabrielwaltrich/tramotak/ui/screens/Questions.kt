package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.FileUpload
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.AttemptAnswerEntity
import io.github.gabrielwaltrich.tramotak.data.AttemptEntity
import io.github.gabrielwaltrich.tramotak.data.QuestionBankEntity
import io.github.gabrielwaltrich.tramotak.data.QuestionEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.questions.QuestionAnswerData
import io.github.gabrielwaltrich.tramotak.questions.QuestionDraft
import io.github.gabrielwaltrich.tramotak.questions.QuestionEngine
import io.github.gabrielwaltrich.tramotak.questions.QuestionKeyData
import io.github.gabrielwaltrich.tramotak.questions.QuestionOption
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString

@Composable
fun QuestionBanksScreen(app: TramotakApp, nav: Nav) {
    val dao = app.db.questions()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val banks by dao.banks().collectAsState(emptyList())
    var adding by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    val importPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            notice = try {
                val text = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() } }
                    ?: throw IllegalStateException("Não foi possível ler o arquivo.")
                val name = uri.lastPathSegment?.substringAfterLast('/') ?: "Banco"
                val parsed = when {
                    name.endsWith(".json", true) || text.trimStart().startsWith("{") || text.trimStart().startsWith("[") -> QuestionEngine.parseJson(text)
                    name.endsWith(".csv", true) || name.endsWith(".tsv", true) -> QuestionEngine.parseCsv(text)
                    else -> QuestionEngine.parseGift(text)
                }
                if (parsed.questions.isEmpty()) throw IllegalArgumentException("Nenhuma questão válida encontrada (${parsed.skipped} puladas).")
                val t = System.currentTimeMillis() / 1000
                val bankId = Repository.newId()
                dao.putBank(QuestionBankEntity(bankId, parsed.title ?: name.substringBeforeLast('.'), parsed.description, null, t, t))
                parsed.questions.forEachIndexed { idx, q ->
                    dao.putQuestion(
                        QuestionEntity(
                            Repository.newId(), bankId, q.type, q.statement,
                            QuestionEngine.json.encodeToString(q.options),
                            QuestionEngine.json.encodeToString(q.key),
                            q.explanation, q.topic, q.difficulty, q.points, t + idx, t + idx,
                        ),
                    )
                }
                "Importadas ${parsed.questions.size} questão(ões)" + if (parsed.skipped > 0) " (${parsed.skipped} puladas)." else "."
            } catch (e: Exception) { "Erro ao importar: ${e.message}" }
        }
    }

    Scaffold(
        topBar = { BackBar("Questões e Simulados", nav) },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Novo banco") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            Row(Modifier.padding(16.dp, 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { importPicker.launch(arrayOf("*/*")) }) {
                    Icon(Icons.Filled.FileUpload, null)
                    Text(" Importar JSON / CSV / GIFT")
                }
            }
            notice?.let { Text(it, Modifier.padding(16.dp, 4.dp), color = MaterialTheme.colorScheme.primary) }
            if (banks.isEmpty()) Empty("Nenhum banco de questões ainda. Crie um ou importe JSON, CSV ou GIFT (Moodle).")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(banks, key = { it.id }) { b ->
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.QuestionBank(b.id)) }) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(b.title, style = MaterialTheme.typography.titleMedium)
                                if (b.description.isNotBlank()) Text(b.description, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = {
                                scope.launch { dao.deleteQuestionsOfBank(b.id); dao.deleteBankRow(b.id) }
                            }) { Icon(Icons.Filled.Delete, contentDescription = "Excluir banco") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Novo banco de questões") },
        text = { OutlinedTextField(title, { title = it }, singleLine = true, label = { Text("Nome") }) },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = {
                val t = System.currentTimeMillis() / 1000
                scope.launch { dao.putBank(QuestionBankEntity(Repository.newId(), title.trim(), "", null, t, t)) }
                title = ""; adding = false
            }) { Text("Criar") }
        },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
}

@Composable
fun QuestionBankScreen(app: TramotakApp, bankId: String, nav: Nav) {
    val dao = app.db.questions()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val questions by dao.questionsOf(bankId).collectAsState(emptyList())
    val attempts by dao.attemptsOf(bankId).collectAsState(emptyList())
    var bank by remember { mutableStateOf<QuestionBankEntity?>(null) }
    var adding by remember { mutableStateOf(false) }
    var exportFmt by remember { mutableStateOf("json") }
    var notice by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(bankId) { bank = dao.bank(bankId) }

    val exporter = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
        if (uri != null) scope.launch {
            notice = try {
                val content = when (exportFmt) {
                    "csv" -> QuestionEngine.exportCsv(questions)
                    "gift" -> QuestionEngine.exportGift(questions)
                    else -> QuestionEngine.exportJson(bank?.title ?: "Banco", bank?.description ?: "", questions)
                }
                withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(content.toByteArray()) } }
                "Exportado em .${exportFmt}."
            } catch (e: Exception) { "Falhou: ${e.message}" }
        }
    }

    Scaffold(
        topBar = { BackBar(bank?.title ?: "Banco", nav) },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Nova questão") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            Row(Modifier.padding(16.dp, 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { nav.open(Detail.Exam(bankId)) }, enabled = questions.isNotEmpty()) {
                    Icon(Icons.Filled.PlayArrow, null); Text(" Simulado")
                }
                OutlinedButton(onClick = { exportFmt = "json"; exporter.launch("questoes.json") }, enabled = questions.isNotEmpty()) { Icon(Icons.Filled.FileDownload, null); Text(" JSON") }
                OutlinedButton(onClick = { exportFmt = "csv"; exporter.launch("questoes.csv") }, enabled = questions.isNotEmpty()) { Text("CSV") }
                OutlinedButton(onClick = { exportFmt = "gift"; exporter.launch("questoes.gift") }, enabled = questions.isNotEmpty()) { Text("GIFT") }
            }
            notice?.let { Text(it, Modifier.padding(16.dp, 4.dp), color = MaterialTheme.colorScheme.primary) }
            if (attempts.isNotEmpty()) {
                val last = attempts.first()
                val pct = if (last.totalPoints > 0) (last.earnedPoints / last.totalPoints * 100).toInt() else 0
                Text("Último simulado: ${last.earnedPoints}/${last.totalPoints} pts ($pct%) · ${attempts.size} tentativa(s)", Modifier.padding(16.dp, 4.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            }
            if (questions.isEmpty()) Empty("Nenhuma questão neste banco. Toque em + para criar.")
            LazyColumn(contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 80.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(questions, key = { it.id }) { q ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.Top) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("${QuestionEngine.TYPE_LABELS[q.type] ?: q.type}" + if (q.topic.isNotBlank()) " · ${q.topic}" else "", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                Text(QuestionEngine.formatMathText(q.statement))
                            }
                            IconButton(onClick = { scope.launch { dao.deleteQuestion(q.id) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar questão") }
                        }
                    }
                }
            }
        }
    }
    if (adding) NewQuestionDialog(
        onDismiss = { adding = false },
        onSave = { d ->
            val t = System.currentTimeMillis() / 1000
            scope.launch {
                dao.putQuestion(
                    QuestionEntity(
                        Repository.newId(), bankId, d.type, d.statement,
                        QuestionEngine.json.encodeToString(d.options),
                        QuestionEngine.json.encodeToString(d.key),
                        d.explanation, d.topic, d.difficulty, d.points, t, t,
                    ),
                )
            }
            adding = false
        },
    )
}

@Composable
private fun NewQuestionDialog(onDismiss: () -> Unit, onSave: (QuestionDraft) -> Unit) {
    var type by remember { mutableStateOf("single") }
    var statement by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var explanation by remember { mutableStateOf("") }
    var optA by remember { mutableStateOf("") }
    var optB by remember { mutableStateOf("") }
    var optC by remember { mutableStateOf("") }
    var optD by remember { mutableStateOf("") }
    var correctIdx by remember { mutableIntStateOf(0) }
    var correctMulti by remember { mutableStateOf(setOf(0)) }
    var tfValue by remember { mutableStateOf(true) }
    var shortAns by remember { mutableStateOf("") }
    var essayRef by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Nova questão") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf("single" to "Única", "multiple" to "Múltipla", "truefalse" to "V/F", "short" to "Curta", "essay" to "Dissert.").forEach { (id, lbl) ->
                        FilterChip(selected = type == id, onClick = { type = id }, label = { Text(lbl) })
                    }
                }
                OutlinedTextField(statement, { statement = it }, label = { Text("Enunciado (aceita \$LaTeX\$)") }, minLines = 2)
                OutlinedTextField(topic, { topic = it }, label = { Text("Tópico (opcional)") }, singleLine = true)
                when (type) {
                    "single", "multiple" -> {
                        val fields = listOf(optA to { s: String -> optA = s }, optB to { s: String -> optB = s }, optC to { s: String -> optC = s }, optD to { s: String -> optD = s })
                        fields.forEachIndexed { idx, (v, set) ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (type == "single") RadioButton(selected = correctIdx == idx, onClick = { correctIdx = idx })
                                else Checkbox(checked = idx in correctMulti, onCheckedChange = { correctMulti = if (it) correctMulti + idx else correctMulti - idx })
                                OutlinedTextField(v, set, Modifier.weight(1f), label = { Text("Alternativa ${'A' + idx}") }, singleLine = true)
                            }
                        }
                    }
                    "truefalse" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = tfValue, onClick = { tfValue = true }, label = { Text("Verdadeiro") })
                        FilterChip(selected = !tfValue, onClick = { tfValue = false }, label = { Text("Falso") })
                    }
                    "short" -> OutlinedTextField(shortAns, { shortAns = it }, label = { Text("Respostas aceitas (separadas por |)") }, singleLine = true)
                    "essay" -> OutlinedTextField(essayRef, { essayRef = it }, label = { Text("Resposta de referência") }, minLines = 2)
                }
                OutlinedTextField(explanation, { explanation = it }, label = { Text("Explicação (opcional)") }, minLines = 2)
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelSmall) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                try {
                    val opts = listOf(optA, optB, optC, optD).mapIndexedNotNull { i, t -> t.trim().takeIf { it.isNotEmpty() }?.let { QuestionOption("o${i + 1}", it) } }
                    val key = when (type) {
                        "single" -> QuestionKeyData("single", correct = "o${correctIdx + 1}")
                        "multiple" -> QuestionKeyData("multiple", correctList = correctMulti.map { "o${it + 1}" })
                        "truefalse" -> QuestionKeyData("truefalse", correctBool = tfValue)
                        "short" -> QuestionKeyData("short", accepted = shortAns.split('|'))
                        else -> QuestionKeyData("essay", reference = essayRef)
                    }
                    onSave(QuestionEngine.validate(QuestionDraft(type, statement, opts, key, explanation, topic)))
                } catch (e: Exception) { error = e.message }
            }) { Text("Salvar") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
fun ExamScreen(app: TramotakApp, bankId: String, nav: Nav) {
    val dao = app.db.questions()
    val scope = rememberCoroutineScope()
    var questions by remember { mutableStateOf<List<QuestionEntity>>(emptyList()) }
    var bankTitle by remember { mutableStateOf("Simulado") }
    val answers = remember { mutableStateMapOf<String, QuestionAnswerData>() }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var submitted by remember { mutableStateOf(false) }
    var earned by remember { mutableStateOf(0.0) }
    var total by remember { mutableStateOf(0.0) }

    LaunchedEffect(bankId) {
        bankTitle = dao.bank(bankId)?.title ?: "Simulado"
        questions = dao.questionsSnapshot(bankId).shuffled()
    }
    LaunchedEffect(submitted) {
        while (!submitted) { delay(1000); elapsedSec++ }
    }

    Scaffold(topBar = { BackBar("$bankTitle · ${fmtTime(elapsedSec.toDouble())}", nav) }) { inner ->
        LazyColumn(Modifier.padding(inner), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (submitted) {
                item {
                    val pct = if (total > 0) (earned / total * 100).toInt() else 0
                    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Resultado: $earned / $total pts ($pct%)", style = MaterialTheme.typography.titleLarge)
                            val byTopic = questions.groupBy { it.topic.ifBlank { "Geral" } }
                            byTopic.forEach { (topic, qs) ->
                                val ok = qs.count { q -> QuestionEngine.grade(QuestionEngine.parseKey(q.keyJson), q.points, answers[q.id]).correct == true }
                                Text("$topic: $ok/${qs.size}", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
            items(questions, key = { it.id }) { q ->
                val opts = remember(q.optionsJson) { QuestionEngine.parseOptions(q.optionsJson) }
                val key = remember(q.keyJson) { QuestionEngine.parseKey(q.keyJson) }
                val cur = answers[q.id]
                val g = if (submitted) QuestionEngine.grade(key, q.points, cur) else null
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(QuestionEngine.formatMathText(q.statement), style = MaterialTheme.typography.titleSmall)
                        when (q.type) {
                            "single" -> opts.forEach { o ->
                                Row(Modifier.fillMaxWidth().clickable(enabled = !submitted) { answers[q.id] = QuestionAnswerData("single", choice = o.id) }, verticalAlignment = Alignment.CenterVertically) {
                                    RadioButton(selected = cur?.choice == o.id, onClick = { if (!submitted) answers[q.id] = QuestionAnswerData("single", choice = o.id) })
                                    Text(QuestionEngine.formatMathText(o.text))
                                }
                            }
                            "multiple" -> opts.forEach { o ->
                                val set = cur?.choices?.toSet().orEmpty()
                                Row(Modifier.fillMaxWidth().clickable(enabled = !submitted) {
                                    val next = if (o.id in set) set - o.id else set + o.id
                                    answers[q.id] = QuestionAnswerData("multiple", choices = next.toList())
                                }, verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(checked = o.id in set, onCheckedChange = { if (!submitted) answers[q.id] = QuestionAnswerData("multiple", choices = (if (it) set + o.id else set - o.id).toList()) })
                                    Text(QuestionEngine.formatMathText(o.text))
                                }
                            }
                            "truefalse" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilterChip(selected = cur?.value == true, onClick = { if (!submitted) answers[q.id] = QuestionAnswerData("truefalse", value = true) }, label = { Text("Verdadeiro") })
                                FilterChip(selected = cur?.value == false, onClick = { if (!submitted) answers[q.id] = QuestionAnswerData("truefalse", value = false) }, label = { Text("Falso") })
                            }
                            else -> OutlinedTextField(
                                value = cur?.text ?: "",
                                onValueChange = { if (!submitted) answers[q.id] = QuestionAnswerData(q.type, text = it) },
                                label = { Text(if (q.type == "short") "Sua resposta" else "Resposta dissertativa") },
                                minLines = if (q.type == "essay") 3 else 1,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        if (submitted && g != null) {
                            val badge = when (g.correct) { true -> "Correta (+${g.points})"; false -> "Incorreta"; null -> "Dissertativa (compare com a referência)" }
                            Text(badge, color = if (g.correct == true) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium)
                            if (q.type == "essay" && key.reference.isNotBlank()) Text("Referência: ${key.reference}", style = MaterialTheme.typography.bodySmall)
                            if (q.explanation.isNotBlank()) Text("Explicação: ${QuestionEngine.formatMathText(q.explanation)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            if (!submitted && questions.isNotEmpty()) item {
                Button(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        val nowSec = System.currentTimeMillis() / 1000
                        val attemptId = Repository.newId()
                        var sumEarned = 0.0
                        var sumTotal = 0.0
                        val rows = questions.map { q ->
                            val ans = answers[q.id]
                            val gr = QuestionEngine.grade(QuestionEngine.parseKey(q.keyJson), q.points, ans)
                            sumTotal += q.points
                            sumEarned += gr.points
                            AttemptAnswerEntity(
                                Repository.newId(), attemptId, q.id,
                                ans?.let { QuestionEngine.json.encodeToString(it) } ?: "{}",
                                when (gr.correct) { true -> 1; false -> 0; null -> null },
                                gr.points,
                            )
                        }
                        earned = sumEarned; total = sumTotal; submitted = true
                        scope.launch {
                            dao.putAttempt(AttemptEntity(attemptId, bankId, bankTitle, nowSec - elapsedSec, nowSec, null, sumTotal, sumEarned))
                            rows.forEach { dao.putAnswer(it) }
                            if (elapsedSec >= 5) app.repo.recordSession(elapsedSec, "questions")
                        }
                    },
                ) { Text("Finalizar e corrigir") }
            }
        }
    }
}
