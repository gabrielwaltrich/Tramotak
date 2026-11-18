package io.github.gabrielwaltrich.tramotak

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Notes
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Style
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import io.github.gabrielwaltrich.tramotak.ui.TramotakTheme

private data class Tab(val label: String, val icon: ImageVector, val note: String)

private val TABS = listOf(
    Tab("Início", Icons.Filled.Home, "Continuar assistindo, metas e sequência de estudo."),
    Tab("Cursos", Icons.Filled.PlayCircle, "Cursos da sua pasta do Google Drive, com streaming."),
    Tab("Revisar", Icons.Filled.Style, "Flashcards com repetição espaçada (FSRS)."),
    Tab("Anotações", Icons.Filled.Notes, "Anotações com horário, sincronizadas com o computador."),
    Tab("Ajustes", Icons.Filled.Settings, "Conta do Google, sincronização e aparência."),
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { TramotakTheme { TramotakApp() } }
    }
}

@Composable
private fun TramotakApp() {
    var selected by remember { mutableIntStateOf(0) }
    Scaffold(
        bottomBar = {
            NavigationBar {
                TABS.forEachIndexed { index, tab ->
                    NavigationBarItem(
                        selected = selected == index,
                        onClick = { selected = index },
                        icon = { Icon(tab.icon, contentDescription = null) },
                        label = { Text(tab.label) },
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
            // Telas reais entram nos próximos marcos (docs/PLANO-ANDROID.md, M2 em diante).
            Text("${TABS[selected].label}\n\n${TABS[selected].note}\n\n(em construção)")
        }
    }
}
