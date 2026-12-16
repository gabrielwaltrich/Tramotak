package io.github.gabrielwaltrich.tramotak.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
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
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.ui.screens.CourseScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.CoursesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DeckScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DrivePickerScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.HomeScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.LessonScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.PlannerScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.PomodoroScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ProgressScreen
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

/** Telas de detalhe empilhadas por cima da aba atual (serializadas para sobreviver à rotação). */
sealed interface Detail {
    data class Course(val id: String) : Detail
    data class Lesson(val course: String, val rel: String, val startAt: Double? = null) : Detail
    data class Deck(val id: String) : Detail
    data class Study(val deckId: String) : Detail
    data object DrivePicker : Detail
    data object Progress : Detail
    data object Pomodoro : Detail
    data class Planner(val courseId: String? = null) : Detail
}

private val DetailStackSaver = listSaver<List<Detail>, String>(
    save = { list ->
        list.map { d ->
            when (d) {
                is Detail.Course -> "course\u0000${d.id}"
                is Detail.Lesson -> "lesson\u0000${d.course}\u0000${d.rel}\u0000${d.startAt ?: ""}"
                is Detail.Deck -> "deck\u0000${d.id}"
                is Detail.Study -> "study\u0000${d.deckId}"
                Detail.DrivePicker -> "drivePicker"
                Detail.Progress -> "progress"
                Detail.Pomodoro -> "pomodoro"
                is Detail.Planner -> "planner\u0000${d.courseId ?: ""}"
            }
        }
    },
    restore = { saved ->
        saved.mapNotNull { raw ->
            val p = raw.split('\u0000')
            when (p.getOrNull(0)) {
                "course" -> p.getOrNull(1)?.let { Detail.Course(it) }
                "lesson" -> if (p.size >= 3) Detail.Lesson(p[1], p[2], p.getOrNull(3)?.toDoubleOrNull()) else null
                "deck" -> p.getOrNull(1)?.let { Detail.Deck(it) }
                "study" -> p.getOrNull(1)?.let { Detail.Study(it) }
                "drivePicker" -> Detail.DrivePicker
                "progress" -> Detail.Progress
                "pomodoro" -> Detail.Pomodoro
                "planner" -> Detail.Planner(p.getOrNull(1)?.takeIf { it.isNotEmpty() })
                else -> null
            }
        }
    },
)

class Nav(val open: (Detail) -> Unit, val back: () -> Unit, val goTab: (Tab) -> Unit)

@Composable
fun TramotakApp(app: TramotakApp, initialTab: Tab = Tab.Home) {
    var tab by rememberSaveable { mutableStateOf(initialTab) }
    var stack by rememberSaveable(stateSaver = DetailStackSaver) { mutableStateOf(emptyList()) }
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
            Detail.Progress -> ProgressScreen(app, nav)
            Detail.Pomodoro -> PomodoroScreen(app, nav)
            is Detail.Planner -> PlannerScreen(app, nav, detail.courseId)
        }
        return
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 600.dp
        if (wide) {
            Row(Modifier.fillMaxSize()) {
                NavigationRail {
                    Tab.entries.forEach { t ->
                        NavigationRailItem(
                            selected = tab == t,
                            onClick = { tab = t },
                            icon = { Icon(t.icon, contentDescription = t.label) },
                            label = { Text(t.label) },
                        )
                    }
                }
                Scaffold { inner -> TabContent(tab, app, nav, Modifier.padding(inner).fillMaxSize()) }
            }
        } else {
            Scaffold(
                bottomBar = {
                    NavigationBar {
                        Tab.entries.forEach { t ->
                            NavigationBarItem(
                                selected = tab == t,
                                onClick = { tab = t },
                                icon = { Icon(t.icon, contentDescription = t.label) },
                                label = { Text(t.label) },
                            )
                        }
                    }
                },
            ) { inner ->
                TabContent(tab, app, nav, Modifier.padding(inner).fillMaxSize())
            }
        }
    }
}

@Composable
private fun TabContent(tab: Tab, app: TramotakApp, nav: Nav, modifier: Modifier) {
    when (tab) {
        Tab.Home -> HomeScreen(app, nav, modifier)
        Tab.Courses -> CoursesScreen(app, nav, modifier)
        Tab.Review -> ReviewScreen(app, nav, modifier)
        Tab.Notes -> NotesScreen(app, nav, modifier)
        Tab.Settings -> SettingsScreen(app, modifier)
    }
}
