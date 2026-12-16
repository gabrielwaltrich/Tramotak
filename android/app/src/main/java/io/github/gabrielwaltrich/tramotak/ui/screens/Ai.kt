package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.ai.AI_PROVIDERS
import io.github.gabrielwaltrich.tramotak.ai.AiClient
import io.github.gabrielwaltrich.tramotak.ai.AiConfig
import io.github.gabrielwaltrich.tramotak.ai.GeneratedCard
import io.github.gabrielwaltrich.tramotak.ai.GeneratedQuiz
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.QuestionBankEntity
import io.github.gabrielwaltrich.tramotak.data.QuestionEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.questions.QuestionEngine
import io.github.gabrielwaltrich.tramotak.questions.QuestionKeyData
import io.github.gabrielwaltrich.tramotak.questions.QuestionOption
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Composable
fun AiScreen(app: TramotakApp, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val json = remember { Json { ignoreUnknownKeys = true; encodeDefaults = true } }
    val decks by app.repo.decks.collectAsState(emptyList())
    val banks by app.db.questions().banks().collectAsState(emptyList())

    var tab by remember { mutableIntStateOf(0) } // 0=Gerar, 1=Chat, 2=Configurar/Transcrição
    var config by remember { mutableStateOf(AiConfig()) }
    var material by remember { mutableStateOf("") }
    var question by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf<String?>(null) }
    var outputText by remember { mutableStateOf<String?>(null) }
    var genCards by remember { mutableStateOf<List<GeneratedCard>>(emptyList()) }
    var genQuiz by remember { mutableStateOf<List<GeneratedQuiz>>(emptyList()) }

    var apiKeyInput by remember { mutableStateOf("") }
    var sttKeyInput by remember { mutableStateOf("") }
    var hasProviderKey by remember { mutableStateOf(false) }
    var hasSttKey by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        app.db.sync().kv("ai.config")?.let { runCatching { json.decodeFromString<AiConfig>(it) }.getOrNull()?.let { c -> config = c } }
        hasProviderKey = app.aiKeys.hasKey(config.provider)
        hasSttKey = app.aiKeys.hasKey("stt")
    }

    val audioPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            busy = true; status = "Transcrevendo áudio na nuvem…"
            try {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                    ?: throw IllegalStateException("Não foi possível ler o arquivo de áudio.")
                val name = uri.lastPathSegment?.substringAfterLast('/') ?: "audio.mp3"
                val text = app.ai.transcribeAudio(config, name, bytes)
                material = text
                tab = 0
                status = "Transcrição pronta (${text.length} caracteres). Agora você pode gerar cartas, questões ou resumo."
            } catch (e: Exception) {
                status = "Falhou: ${e.message}"
            }
            busy = false
        }
    }

    Scaffold(topBar = { BackBar("Assistente de IA", nav) }) { inner ->
        Column(Modifier.padding(inner).verticalScroll(rememberScrollState())) {
            TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Gerar") })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Perguntar") })
                Tab(selected = tab == 2, onClick = { tab = 2 }, text = { Text("Configurar") })
            }
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                status?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                when (tab) {
                    0 -> {
                        Text("Privacidade: apenas o conteúdo colado ou transcrito abaixo é enviado à IA — nunca nomes de cursos ou arquivos.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        OutlinedTextField(material, { material = it }, Modifier.fillMaxWidth(), label = { Text("Conteúdo da aula (transcrição, legenda ou texto)") }, minLines = 5)
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(enabled = !busy && material.trim().length >= 30, onClick = {
                                busy = true; status = "Gerando flashcards…"; genCards = emptyList()
                                scope.launch {
                                    try {
                                        val cards = app.ai.generateFlashcards(config, material, 5)
                                        genCards = cards
                                        status = "${cards.size} flashcard(s) gerados. Revise e salve abaixo."
                                    } catch (e: Exception) { status = e.message }
                                    busy = false
                                }
                            }) { Text("Flashcards") }
                            Button(enabled = !busy && material.trim().length >= 30, onClick = {
                                busy = true; status = "Gerando revisão rápida…"; genQuiz = emptyList()
                                scope.launch {
                                    try {
                                        val qs = app.ai.generateQuiz(config, material, 4)
                                        genQuiz = qs
                                        status = "${qs.size} questão(ões) geradas."
                                    } catch (e: Exception) { status = e.message }
                                    busy = false
                                }
                            }) { Text("Revisão rápida") }
                            OutlinedButton(enabled = !busy && material.trim().length >= 30, onClick = {
                                busy = true; status = "Gerando resumo…"; outputText = null
                                scope.launch {
                                    try {
                                        outputText = app.ai.complete(config, AiClient.CONTENT_RULES, "Faça um resumo claro em tópicos do conteúdo abaixo:\n\n${material.take(40_000)}")
                                        status = "Resumo gerado."
                                    } catch (e: Exception) { status = e.message }
                                    busy = false
                                }
                            }) { Text("Resumo") }
                        }
                        if (genCards.isNotEmpty()) {
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Flashcards sugeridos (${genCards.size})", style = MaterialTheme.typography.titleSmall)
                                    genCards.forEach { c ->
                                        Text("• ${c.front}\n  → ${c.back}", style = MaterialTheme.typography.bodySmall)
                                    }
                                    Button(onClick = {
                                        scope.launch {
                                            val deckId = decks.firstOrNull()?.id ?: app.repo.addDeck("Gerados pela IA").id
                                            genCards.forEach { app.repo.addCard(deckId, it.front, it.back) }
                                            status = "${genCards.size} carta(s) salvas no baralho."
                                            genCards = emptyList()
                                        }
                                    }) { Text("Salvar todos no baralho") }
                                }
                            }
                        }
                        if (genQuiz.isNotEmpty()) {
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Questões geradas (${genQuiz.size})", style = MaterialTheme.typography.titleSmall)
                                    genQuiz.forEach { q ->
                                        Text("• ${q.statement}", style = MaterialTheme.typography.bodyMedium)
                                        Text("  Resposta: ${q.options.getOrElse(q.correctIndex) { "" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                                    }
                                    Button(onClick = {
                                        scope.launch {
                                            val t = System.currentTimeMillis() / 1000
                                            val bankId = banks.firstOrNull()?.id ?: Repository.newId().also {
                                                app.db.questions().putBank(QuestionBankEntity(it, "Geradas pela IA", "", null, t, t))
                                            }
                                            genQuiz.forEachIndexed { idx, q ->
                                                val opts = q.options.mapIndexed { i, o -> QuestionOption("o${i + 1}", o) }
                                                val key = QuestionKeyData("single", correct = "o${q.correctIndex + 1}")
                                                app.db.questions().putQuestion(
                                                    QuestionEntity(Repository.newId(), bankId, "single", q.statement, QuestionEngine.json.encodeToString(opts), QuestionEngine.json.encodeToString(key), q.explanation, "", 3, 1.0, t + idx, t + idx),
                                                )
                                            }
                                            status = "${genQuiz.size} questão(ões) salvas no banco."
                                            genQuiz = emptyList()
                                        }
                                    }) { Text("Salvar no banco de questões") }
                                }
                            }
                        }
                        outputText?.let { Card(Modifier.fillMaxWidth()) { Text(it, Modifier.padding(14.dp)) } }
                    }
                    1 -> {
                        OutlinedTextField(material, { material = it }, Modifier.fillMaxWidth(), label = { Text("Contexto / trecho (opcional)") }, minLines = 3)
                        OutlinedTextField(question, { question = it }, Modifier.fillMaxWidth(), label = { Text("Sua pergunta sobre o assunto") }, minLines = 2)
                        Button(enabled = !busy && question.isNotBlank(), onClick = {
                            busy = true; status = "Consultando IA…"
                            scope.launch {
                                try {
                                    val prompt = if (material.isBlank()) question else "Material:\n${material.take(30_000)}\n\nPergunta:\n$question"
                                    outputText = app.ai.complete(config, AiClient.CONTENT_RULES, prompt)
                                    status = null
                                } catch (e: Exception) { status = e.message }
                                busy = false
                            }
                        }) { Text("Enviar pergunta") }
                        outputText?.let { Card(Modifier.fillMaxWidth()) { Text(it, Modifier.padding(14.dp)) } }
                    }
                    2 -> {
                        Text("Provedor de IA", style = MaterialTheme.typography.titleMedium)
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            AI_PROVIDERS.forEach { p ->
                                FilterChip(
                                    selected = config.provider == p.id,
                                    onClick = {
                                        config = config.copy(provider = p.id, model = p.defaultModel)
                                        hasProviderKey = app.aiKeys.hasKey(p.id)
                                    },
                                    label = { Text(p.label) },
                                )
                            }
                        }
                        val meta = AI_PROVIDERS.firstOrNull { it.id == config.provider } ?: AI_PROVIDERS[0]
                        Text(meta.hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        OutlinedTextField(config.model, { config = config.copy(model = it) }, Modifier.fillMaxWidth(), label = { Text("Modelo") }, singleLine = true)
                        if (config.provider == "openai" || config.provider == "ollama") {
                            OutlinedTextField(config.baseUrl, { config = config.copy(baseUrl = it) }, Modifier.fillMaxWidth(), label = { Text("URL base") }, singleLine = true)
                        }
                        if (meta.needsKey) {
                            OutlinedTextField(
                                apiKeyInput, { apiKeyInput = it }, Modifier.fillMaxWidth(),
                                label = { Text(if (hasProviderKey) "Nova chave (já salva no Keystore)" else "Chave de API (guardada no Keystore)") },
                                visualTransformation = PasswordVisualTransformation(), singleLine = true,
                            )
                        }
                        Button(onClick = {
                            if (apiKeyInput.isNotBlank()) { app.aiKeys.save(config.provider, apiKeyInput); apiKeyInput = ""; hasProviderKey = true }
                            scope.launch { app.db.sync().putKv(KvEntity("ai.config", json.encodeToString(config))) }
                            status = "Configuração de IA salva com segurança (chave só no Keystore, nunca sincroniza)."
                        }) { Text("Salvar provedor de IA") }

                        Text("Transcrição na nuvem (Groq / OpenAI Whisper)", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                        OutlinedTextField(config.sttEndpoint, { config = config.copy(sttEndpoint = it) }, Modifier.fillMaxWidth(), label = { Text("Endpoint Whisper") }, singleLine = true)
                        OutlinedTextField(
                            sttKeyInput, { sttKeyInput = it }, Modifier.fillMaxWidth(),
                            label = { Text(if (hasSttKey) "Nova chave de transcrição (salva)" else "Chave Groq/OpenAI") },
                            visualTransformation = PasswordVisualTransformation(), singleLine = true,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = {
                                if (sttKeyInput.isNotBlank()) { app.aiKeys.save("stt", sttKeyInput); sttKeyInput = ""; hasSttKey = true }
                                scope.launch { app.db.sync().putKv(KvEntity("ai.config", json.encodeToString(config))) }
                                status = "Configuração de transcrição salva."
                            }) { Text("Salvar chave") }
                            Button(enabled = !busy, onClick = { audioPicker.launch(arrayOf("audio/*", "video/*")) }) { Text("Transcrever arquivo…") }
                        }
                    }
                }
            }
        }
    }
}
