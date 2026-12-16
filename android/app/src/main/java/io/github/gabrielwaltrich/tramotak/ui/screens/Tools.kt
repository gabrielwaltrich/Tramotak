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
import androidx.compose.material.icons.automirrored.filled.Notes
import androidx.compose.material.icons.filled.AccountTree
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Quiz
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav

private data class ToolEntry(val title: String, val subtitle: String, val icon: ImageVector, val detail: Detail)

/** Central de ferramentas de estudo (acesso em 1 toque a todas as telas do desktop). */
@Composable
fun ToolsScreen(app: TramotakApp, nav: Nav, modifier: Modifier) {
    val entries = listOf(
        ToolEntry("Busca global", "Cursos, aulas, anotações, cartas, questões, cadernos e mapas", Icons.Filled.Search, Detail.Search),
        ToolEntry("Planner e Planos", "Tarefas, calendário e planos automáticos por curso", Icons.Filled.CalendarMonth, Detail.Planner()),
        ToolEntry("Questões e Simulados", "5 tipos, LaTeX, simulado cronometrado, JSON/CSV/GIFT", Icons.Filled.Quiz, Detail.QuestionBanks),
        ToolEntry("Cadernos", "Markdown, fórmulas, caneta/stylus e exportar PDF", Icons.Filled.EditNote, Detail.Notebooks),
        ToolEntry("Mapas Mentais", "Editor por toque, Árvore/Organograma/Radial, PNG/JSON", Icons.Filled.AccountTree, Detail.MindMaps),
        ToolEntry("Pomodoro · Modo foco", "Blocos de foco com notificação persistente", Icons.Filled.Timer, Detail.Pomodoro),
        ToolEntry("Progresso e Metas", "Meta diária, sequência, mapa de atividade e 30 dias", Icons.Filled.BarChart, Detail.Progress),
        ToolEntry("Anotações", "Todas as notas das aulas com horário clicável", Icons.AutoMirrored.Filled.Notes, Detail.NotesList),
        ToolEntry("Assistente de IA", "Gerar flashcards, questões, resumos e chat do curso", Icons.Filled.AutoAwesome, Detail.Ai),
    )
    Column(modifier) {
        ScreenTitle("Estudar", "Todas as ferramentas de estudo em um só lugar.")
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(entries, key = { it.title }) { e ->
                Card(Modifier.fillMaxWidth().clickable { nav.open(e.detail) }) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Icon(e.icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Column(Modifier.weight(1f)) {
                            Text(e.title, style = MaterialTheme.typography.titleMedium)
                            Text(e.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}
