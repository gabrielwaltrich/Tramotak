package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.dp

/** Introdução guiada na primeira execução (M6): meta diária + curso de exemplo opcional. */
@Composable
fun OnboardingDialog(onFinish: (goalMinutes: Int, createDemo: Boolean) -> Unit) {
    var goal by remember { mutableIntStateOf(30) }
    AlertDialog(
        onDismissRequest = { onFinish(goal, false) },
        title = { Text("Bem-vindo ao Tramotak") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Estude cursos no seu celular com progresso, anotações, flashcards FSRS, simulados, cadernos e mapas mentais — 100% offline ou sincronizado pelo seu Google Drive.")
                Text("Qual sua meta diária de estudo?", style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(15, 30, 60, 90).forEach { m ->
                        FilterChip(selected = goal == m, onClick = { goal = m }, label = { Text("${m}m") })
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { onFinish(goal, true) }) { Text("Criar curso de exemplo") } },
        dismissButton = { TextButton(onClick = { onFinish(goal, false) }) { Text("Começar vazio") } },
    )
}
