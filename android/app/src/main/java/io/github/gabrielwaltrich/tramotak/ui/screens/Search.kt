package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.search.GlobalSearch
import io.github.gabrielwaltrich.tramotak.search.SearchHit
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

@Composable
fun SearchScreen(app: TramotakApp, nav: Nav) {
    var query by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("Tudo") }
    var hits by remember { mutableStateOf<List<SearchHit>>(emptyList()) }

    LaunchedEffect(query) {
        if (query.isBlank()) { hits = emptyList(); return@LaunchedEffect }
        delay(120)
        hits = withContext(Dispatchers.IO) { GlobalSearch.search(app.db, query) }
    }

    val kinds = listOf("Tudo", "Curso", "Aula", "Anotação", "Flashcard", "Questão", "Caderno", "Mapa mental")
    val filtered = remember(hits, filter) { if (filter == "Tudo") hits else hits.filter { it.kind == filter } }

    Scaffold(topBar = { BackBar("Busca global", nav) }) { inner ->
        Column(Modifier.padding(inner)) {
            OutlinedTextField(
                query, { query = it },
                Modifier.fillMaxWidth().padding(16.dp, 8.dp),
                placeholder = { Text("Buscar em cursos, aulas, notas, cartas, questões, cadernos…") },
                singleLine = true,
            )
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                kinds.forEach { k -> FilterChip(selected = filter == k, onClick = { filter = k }, label = { Text(k) }) }
            }
            if (query.isBlank()) Empty("Digite qualquer palavra para procurar em todo o app (sem acento).")
            else if (filtered.isEmpty()) Empty("Nenhum resultado para \"$query\".")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                itemsIndexed(filtered, key = { i, h -> "$i-${h.kind}-${h.title}" }) { _, h ->
                    Card(Modifier.fillMaxWidth().clickable { nav.open(h.detail) }) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(h.kind, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            Text(h.title, style = MaterialTheme.typography.titleSmall, maxLines = 2)
                            Text(h.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
}
