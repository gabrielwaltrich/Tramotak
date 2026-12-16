package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Style
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import io.github.gabrielwaltrich.tramotak.data.NoteEntity
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch

@Composable
fun NotesScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val repo = app.repo
    val notes by repo.allNotes().collectAsState(emptyList())
    val courses by repo.courses.collectAsState(emptyList())
    val decks by repo.decks.collectAsState(emptyList())
    val courseTitle = remember(courses) { courses.associate { it.rootId to it.title } }
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<NoteEntity?>(null) }
    var cardFrom by remember { mutableStateOf<NoteEntity?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    val shown = remember(notes, query, courseTitle) {
        notes.filter {
            query.isBlank() ||
                it.body.contains(query, ignoreCase = true) ||
                lessonTitleOf(it.lessonRel).contains(query, ignoreCase = true) ||
                (courseTitle[it.courseId]?.contains(query, ignoreCase = true) == true)
        }
    }

    Column(modifier) {
        ScreenTitle("Anotações", "De todas as aulas. Toque no horário ou na nota para abrir o ponto exato.")
        OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), placeholder = { Text("Buscar") }, singleLine = true)
        notice?.let { Text(it, Modifier.padding(16.dp, 6.dp), color = MaterialTheme.colorScheme.primary) }
        if (shown.isEmpty()) Empty(if (notes.isEmpty()) "Você ainda não fez anotações. Anote durante uma aula." else "Nada encontrado.")
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.syncId }) { n ->
                Row(
                    Modifier.fillMaxWidth().clickable { nav.open(Detail.Lesson(n.courseId, n.lessonRel, n.timestampSec)) }.padding(vertical = 4.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(Modifier.weight(1f)) {
                        val coursePrefix = courseTitle[n.courseId]?.let { "$it · " } ?: ""
                        val timeSuffix = n.timestampSec?.let { " · ${fmtTime(it)}" } ?: n.page?.let { " · p. $it" } ?: ""
                        Text(coursePrefix + lessonTitleOf(n.lessonRel) + timeSuffix, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Text(n.body)
                    }
                    IconButton(onClick = {
                        scope.launch {
                            val t = System.currentTimeMillis() / 1000
                            val nbs = app.db.notebooks().notebooksSnapshot()
                            val nbId = nbs.firstOrNull()?.id ?: io.github.gabrielwaltrich.tramotak.data.Repository.newId().also {
                                app.db.notebooks().putNotebook(io.github.gabrielwaltrich.tramotak.data.NotebookEntity(it, "Anotações dos cursos", t, t))
                            }
                            val link = n.timestampSec?.let { "[${lessonTitleOf(n.lessonRel)} (${fmtTime(it)})](#/lesson/${n.courseId}|${n.lessonRel}?t=$it)" }
                                ?: "[${lessonTitleOf(n.lessonRel)}](#/lesson/${n.courseId}|${n.lessonRel})"
                            app.db.notebooks().putPage(
                                io.github.gabrielwaltrich.tramotak.data.NotebookPageEntity(
                                    io.github.gabrielwaltrich.tramotak.data.Repository.newId(), nbId, lessonTitleOf(n.lessonRel),
                                    "$link\n\n${n.body}\n", "[]", 0, t, t,
                                ),
                            )
                            notice = "Anotação enviada para o caderno com link clicável."
                        }
                    }) { Icon(Icons.Filled.EditNote, contentDescription = "Enviar para caderno") }
                    IconButton(onClick = { cardFrom = n }) { Icon(Icons.Filled.Style, contentDescription = "Criar flashcard") }
                    IconButton(onClick = { editing = n }) { Icon(Icons.Filled.Edit, contentDescription = "Editar") }
                    IconButton(onClick = { scope.launch { repo.deleteNote(n.syncId) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar") }
                }
            }
        }
    }
    editing?.let { n ->
        var text by remember(n.syncId) { mutableStateOf(n.body) }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text("Editar anotação") },
            text = { OutlinedTextField(text, { text = it }, minLines = 3) },
            confirmButton = { TextButton(onClick = { scope.launch { repo.editNote(n.syncId, text) }; editing = null }, enabled = text.isNotBlank()) { Text("Salvar") } },
            dismissButton = { TextButton(onClick = { editing = null }) { Text("Cancelar") } },
        )
    }
    cardFrom?.let { n ->
        CreateCardFromNoteDialog(
            note = n,
            decks = decks,
            onDismiss = { cardFrom = null },
            onCreate = { deckId, newDeckName, front, back ->
                scope.launch {
                    val target = deckId ?: repo.addDeck(newDeckName.ifBlank { courseTitle[n.courseId] ?: "Flashcards" }, courseId = n.courseId).id
                    repo.addCard(target, front, back, n.courseId, n.lessonRel, n.timestampSec)
                    notice = "Flashcard criado."
                }
                cardFrom = null
            },
        )
    }
}

@Composable
fun CreateCardFromNoteDialog(
    note: NoteEntity,
    decks: List<io.github.gabrielwaltrich.tramotak.data.DeckEntity>,
    onDismiss: () -> Unit,
    onCreate: (deckId: String?, newDeckName: String, front: String, back: String) -> Unit,
) {
    var front by remember(note.syncId) { mutableStateOf("") }
    var back by remember(note.syncId) { mutableStateOf(note.body) }
    var selectedDeck by remember(note.syncId, decks) { mutableStateOf(decks.firstOrNull()?.id) }
    var newDeck by remember(note.syncId) { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Criar flashcard da anotação") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (decks.isNotEmpty()) {
                    Text("Baralho: ${decks.firstOrNull { it.id == selectedDeck }?.name ?: "Novo baralho"}", style = MaterialTheme.typography.labelMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        decks.take(3).forEach { d ->
                            androidx.compose.material3.FilterChip(
                                selected = selectedDeck == d.id,
                                onClick = { selectedDeck = d.id },
                                label = { Text(d.name.take(14)) },
                            )
                        }
                    }
                } else {
                    OutlinedTextField(newDeck, { newDeck = it }, label = { Text("Nome do baralho") }, singleLine = true)
                }
                OutlinedTextField(front, { front = it }, label = { Text("Pergunta (frente)") }, minLines = 2)
                OutlinedTextField(back, { back = it }, label = { Text("Resposta (verso)") }, minLines = 2)
            }
        },
        confirmButton = {
            TextButton(enabled = front.isNotBlank() && back.isNotBlank(), onClick = { onCreate(selectedDeck, newDeck, front, back) }) { Text("Criar") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}
