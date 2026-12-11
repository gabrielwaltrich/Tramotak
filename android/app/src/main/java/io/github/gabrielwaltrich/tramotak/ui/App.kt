package io.github.gabrielwaltrich.tramotak.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.ui.screens.CourseScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.CoursesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DeckScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DrivePickerScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.HomeScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.LessonScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ReviewScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.SettingsScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.StudyScreen

val LocalLogin = androidx.compose.runtime.staticCompositionLocalOf<() -> Unit> { {} }

enum class Tab(val label: String, val icon: ImageVector) {
    Home("Início", Icons.Filled.Home),
    Courses("Cursos", Icons.Filled.PlayCircle),
    Review("Revisar", Icons.Filled.Style),
    Notes("Anotações", Icons.Filled.Notes),
    Settings("Ajustes", Icons.Filled.Settings),
}

/** Telas de detalhe empilhadas por cima da aba atual. */
sealed interface Detail {
    data class Course(val id: String) : Detail
    data class Lesson(val course: String, val rel: String, val startAt: Double? = null) : Detail
    data class Deck(val id: String) : Detail
    data class Study(val deckId: String) : Detail
    data object DrivePicker : Detail
}

class Nav(val open: (Detail) -> Unit, val back: () -> Unit, val goTab: (Tab) -> Unit)

@Composable
fun TramotakApp(app: TramotakApp) {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    var stack by remember { mutableStateOf(listOf<Detail>()) }
    val nav = Nav(
        open = { stack = stack + it },
        back = { stack = stack.dropLast(1) },
        goTab = { tab = it; stack = emptyList() },
    )
    BackHandler(enabled = stack.isNotEmpty()) { nav.back() }

    val detail = stack.lastOrNull()
    if (detail != null) {
        when (detail) {
            is Detail.Course -> CourseScreen(app, detail.id, nav)
            is Detail.Lesson -> LessonScreen(app, detail, nav)
            is Detail.Deck -> DeckScreen(app, detail.id, nav)
            is Detail.Study -> StudyScreen(app, detail.deckId, nav)
            Detail.DrivePicker -> DrivePickerScreen(app, nav)
        }
        return
    }
    Scaffold(
        bottomBar = {
            NavigationBar {
                Tab.entries.forEach { t ->
                    NavigationBarItem(selected = tab == t, onClick = { tab = t }, icon = { Icon(t.icon, contentDescription = null) }, label = { Text(t.label) })
                }
            }
        },
    ) { inner ->
        val m = Modifier.padding(inner)
        when (tab) {
            Tab.Home -> HomeScreen(app, nav, m)
            Tab.Courses -> CoursesScreen(app, nav, m)
            Tab.Review -> ReviewScreen(app, nav, m)
            Tab.Notes -> NotesScreen(app, nav, m)
            Tab.Settings -> SettingsScreen(app, m)
        }
    }
}
