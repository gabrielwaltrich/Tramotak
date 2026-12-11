package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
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
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<NoteEntity?>(null) }
    val shown = notes.filter { query.isBlank() || it.body.contains(query, ignoreCase = true) || lessonTitleOf(it.lessonRel).contains(query, ignoreCase = true) }

    Column(modifier) {
        ScreenTitle("Anotações", "De todas as aulas. Toque para abrir a aula no ponto anotado.")
        OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), placeholder = { Text("Buscar") }, singleLine = true)
        if (shown.isEmpty()) Empty(if (notes.isEmpty()) "Você ainda não fez anotações. Anote durante uma aula." else "Nada encontrado.")
        LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.syncId }) { n ->
                Row(Modifier.fillMaxWidth().clickable { nav.open(Detail.Lesson(n.courseId, n.lessonRel, n.timestampSec)) }, verticalAlignment = androidx.compose.ui.Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text(lessonTitleOf(n.lessonRel) + (n.timestampSec?.let { " · ${fmtTime(it)}" } ?: ""), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Text(n.body)
                    }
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
}
