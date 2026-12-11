package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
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
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.CardEntity
import io.github.gabrielwaltrich.tramotak.data.DeckEntity
import io.github.gabrielwaltrich.tramotak.srs.Fsrs
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch

@Composable
fun ReviewScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val decks by repo.decks.collectAsState(emptyList())
    val counts by repo.deckCounts().collectAsState(emptyList())
    val scope = rememberCoroutineScope()
    var adding by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }

    Scaffold(modifier, floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Novo baralho") } }) { inner ->
        Column(Modifier.padding(inner)) {
            ScreenTitle("Revisar", "Flashcards com repetição espaçada (FSRS).")
            if (decks.isEmpty()) Empty("Nenhum baralho ainda. Toque em + para criar um.")
            LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(decks, key = { it.id }) { d ->
                    val c = counts.firstOrNull { it.deckId == d.id }
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.Deck(d.id)) }) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(d.name, style = MaterialTheme.typography.titleMedium)
                                Text("${c?.total ?: 0} cartas · ${c?.fresh ?: 0} novas · ${c?.due ?: 0} vencidas", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
    val scope = rememberCoroutineScope()
    val cards by repo.cards(id).collectAsState(emptyList())
    var deck by remember { mutableStateOf<DeckEntity?>(null) }
    var adding by remember { mutableStateOf(false) }
    var front by remember { mutableStateOf("") }
    var back by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    LaunchedEffect(id) { deck = app.db.flash().deck(id) }

    Scaffold(
        topBar = { BackBar(deck?.name ?: "Baralho", nav) { IconButton(onClick = { confirm = true }) { Icon(Icons.Filled.Delete, contentDescription = "Excluir baralho") } } },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Nova carta") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            Button(onClick = { nav.open(Detail.Study(id)) }, Modifier.padding(16.dp)) { Text("Estudar agora") }
            if (cards.isEmpty()) Empty("Sem cartas. Toque em + para adicionar.")
            LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp, 0.dp, 16.dp, 80.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(cards, key = { it.id }) { c ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(c.front, style = MaterialTheme.typography.titleSmall)
                                Text(c.back, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(stateLabel(c), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            }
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
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Excluir este baralho?") },
        text = { Text("As cartas e o histórico de revisões dele serão apagados deste aparelho.") },
        confirmButton = { TextButton(onClick = { confirm = false; scope.launch { repo.deleteDeck(id); nav.back() } }) { Text("Excluir") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text("Cancelar") } },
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
    var loaded by remember { mutableStateOf(false) }
    var revealed by remember { mutableStateOf(false) }
    var answered by remember { mutableStateOf(0) }
    var again by remember { mutableStateOf(0) }

    LaunchedEffect(deckId) {
        deck = app.db.flash().deck(deckId)
        queue.clear(); queue.addAll(repo.studyQueue(deckId)); loaded = true
    }

    Scaffold(topBar = { BackBar(deck?.name ?: "Estudar", nav) }) { inner ->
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
            Text("${queue.size} restantes", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Card(Modifier.fillMaxWidth().weight(1f).clickable { revealed = true }) {
                Column(Modifier.padding(24.dp).fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(card.front, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                    if (revealed) {
                        Text("", Modifier.padding(8.dp))
                        Text(card.back, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.primary)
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
                            onClick = {
                                scope.launch {
                                    val updated = repo.answer(card, d, g)
                                    queue.removeAt(0)
                                    answered++
                                    if (g == 1) again++
                                    // Cartas em etapas curtas voltam ainda nesta sessão se vencem em até 20 min.
                                    if (updated.state != "review" && updated.due - now <= 20 * 60) queue.add(updated)
                                    revealed = false
                                }
                            },
                            Modifier.weight(1f), contentPadding = androidx.compose.foundation.layout.PaddingValues(4.dp, 8.dp),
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
