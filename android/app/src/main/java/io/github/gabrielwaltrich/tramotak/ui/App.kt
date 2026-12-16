package io.github.gabrielwaltrich.tramotak.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoStories
import androidx.compose.material.icons.filled.Home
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.ui.screens.AiScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.BackBar
import io.github.gabrielwaltrich.tramotak.ui.screens.CourseScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.CoursesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DeckScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.DrivePickerScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ExamScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.HomeScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.LessonScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.MindMapEditorScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.MindMapsScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotebookPageScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotebookScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotebooksScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.NotesScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.OnboardingDialog
import io.github.gabrielwaltrich.tramotak.ui.screens.PdfReaderScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.PlannerScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.PomodoroScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ProgressScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.QuestionBankScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.QuestionBanksScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ReviewScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.SearchScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.SettingsScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.StudyScreen
import io.github.gabrielwaltrich.tramotak.ui.screens.ToolsScreen
import kotlinx.coroutines.launch

val LocalLogin = androidx.compose.runtime.staticCompositionLocalOf<() -> Unit> { {} }
val LocalEnterPip = androidx.compose.runtime.staticCompositionLocalOf<() -> Unit> { {} }

enum class Tab(val label: String, val icon: ImageVector) {
    Home("Início", Icons.Filled.Home),
    Courses("Cursos", Icons.Filled.PlayCircle),
    Review("Revisar", Icons.Filled.Style),
    Study("Estudar", Icons.Filled.AutoStories),
    Settings("Ajustes", Icons.Filled.Settings),
}

/** Telas de detalhe empilhadas por cima da aba atual (serializadas para sobreviver à rotação). */
sealed interface Detail {
    data class Course(val id: String) : Detail
    data class Lesson(val course: String, val rel: String, val startAt: Double? = null) : Detail
    data class Pdf(val course: String, val lessonRel: String, val fileId: String, val title: String, val assetRel: String? = null, val startPage: Int = 1) : Detail
    data class Deck(val id: String) : Detail
    data class Study(val deckId: String) : Detail
    data object DrivePicker : Detail
    data object Progress : Detail
    data object Pomodoro : Detail
    data class Planner(val courseId: String? = null) : Detail
    data object QuestionBanks : Detail
    data class QuestionBank(val id: String) : Detail
    data class Exam(val bankId: String) : Detail
    data object Notebooks : Detail
    data class Notebook(val id: String) : Detail
    data class NotebookPage(val id: String) : Detail
    data object MindMaps : Detail
    data class MindMap(val id: String) : Detail
    data object Search : Detail
    data object NotesList : Detail
    data object Ai : Detail
}

private val DetailStackSaver = listSaver<List<Detail>, String>(
    save = { list ->
        list.map { d ->
            when (d) {
                is Detail.Course -> "course\u0000${d.id}"
                is Detail.Lesson -> "lesson\u0000${d.course}\u0000${d.rel}\u0000${d.startAt ?: ""}"
                is Detail.Pdf -> "pdf\u0000${d.course}\u0000${d.lessonRel}\u0000${d.fileId}\u0000${d.title}\u0000${d.assetRel ?: ""}\u0000${d.startPage}"
                is Detail.Deck -> "deck\u0000${d.id}"
                is Detail.Study -> "study\u0000${d.deckId}"
                Detail.DrivePicker -> "drivePicker"
                Detail.Progress -> "progress"
                Detail.Pomodoro -> "pomodoro"
                is Detail.Planner -> "planner\u0000${d.courseId ?: ""}"
                Detail.QuestionBanks -> "qbanks"
                is Detail.QuestionBank -> "qbank\u0000${d.id}"
                is Detail.Exam -> "exam\u0000${d.bankId}"
                Detail.Notebooks -> "notebooks"
                is Detail.Notebook -> "notebook\u0000${d.id}"
                is Detail.NotebookPage -> "nbpage\u0000${d.id}"
                Detail.MindMaps -> "mindmaps"
                is Detail.MindMap -> "mindmap\u0000${d.id}"
                Detail.Search -> "search"
                Detail.NotesList -> "noteslist"
                Detail.Ai -> "ai"
            }
        }
    },
    restore = { saved ->
        saved.mapNotNull { raw ->
            val p = raw.split('\u0000')
            when (p.getOrNull(0)) {
                "course" -> p.getOrNull(1)?.let { Detail.Course(it) }
                "lesson" -> if (p.size >= 3) Detail.Lesson(p[1], p[2], p.getOrNull(3)?.toDoubleOrNull()) else null
                "pdf" -> if (p.size >= 5) Detail.Pdf(p[1], p[2], p[3], p[4], p.getOrNull(5)?.takeIf { it.isNotEmpty() }, p.getOrNull(6)?.toIntOrNull() ?: 1) else null
                "deck" -> p.getOrNull(1)?.let { Detail.Deck(it) }
                "study" -> p.getOrNull(1)?.let { Detail.Study(it) }
                "drivePicker" -> Detail.DrivePicker
                "progress" -> Detail.Progress
                "pomodoro" -> Detail.Pomodoro
                "planner" -> Detail.Planner(p.getOrNull(1)?.takeIf { it.isNotEmpty() })
                "qbanks" -> Detail.QuestionBanks
                "qbank" -> p.getOrNull(1)?.let { Detail.QuestionBank(it) }
                "exam" -> p.getOrNull(1)?.let { Detail.Exam(it) }
                "notebooks" -> Detail.Notebooks
                "notebook" -> p.getOrNull(1)?.let { Detail.Notebook(it) }
                "nbpage" -> p.getOrNull(1)?.let { Detail.NotebookPage(it) }
                "mindmaps" -> Detail.MindMaps
                "mindmap" -> p.getOrNull(1)?.let { Detail.MindMap(it) }
                "search" -> Detail.Search
                "noteslist" -> Detail.NotesList
                "ai" -> Detail.Ai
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
    val courses by app.repo.courses.collectAsState(emptyList())
    val scope = rememberCoroutineScope()
    var showOnboarding by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val done = app.db.sync().kv("onboarding.done")
        if (done == null && app.db.library().allCoursesSnapshot().isEmpty()) showOnboarding = true
    }

    val nav = Nav(
        open = { stack = stack + it },
        back = { stack = stack.dropLast(1) },
        goTab = { tab = it; stack = emptyList() },
    )
    BackHandler(enabled = stack.isNotEmpty()) { nav.back() }

    if (showOnboarding) {
        OnboardingDialog { goal, demo ->
            showOnboarding = false
            scope.launch {
                app.db.sync().putKv(KvEntity("onboarding.done", "1"))
                app.db.sync().putKv(KvEntity("study.dailyGoalMin", goal.toString()))
                if (demo) app.repo.createDemoCourse()
            }
        }
    }

    val detail = stack.lastOrNull()
    if (detail != null) {
        when (detail) {
            is Detail.Course -> CourseScreen(app, detail.id, nav)
            is Detail.Lesson -> LessonScreen(app, detail, nav)
            is Detail.Pdf -> PdfReaderScreen(app, detail, nav)
            is Detail.Deck -> DeckScreen(app, detail.id, nav)
            is Detail.Study -> StudyScreen(app, detail.deckId, nav)
            Detail.DrivePicker -> DrivePickerScreen(app, nav)
            Detail.Progress -> ProgressScreen(app, nav)
            Detail.Pomodoro -> PomodoroScreen(app, nav)
            is Detail.Planner -> PlannerScreen(app, nav, detail.courseId)
            Detail.QuestionBanks -> QuestionBanksScreen(app, nav)
            is Detail.QuestionBank -> QuestionBankScreen(app, detail.id, nav)
            is Detail.Exam -> ExamScreen(app, detail.bankId, nav)
            Detail.Notebooks -> NotebooksScreen(app, nav)
            is Detail.Notebook -> NotebookScreen(app, detail.id, nav)
            is Detail.NotebookPage -> NotebookPageScreen(app, detail.id, nav)
            Detail.MindMaps -> MindMapsScreen(app, nav)
            is Detail.MindMap -> MindMapEditorScreen(app, detail.id, nav)
            Detail.Search -> SearchScreen(app, nav)
            Detail.NotesList -> Scaffold(topBar = { BackBar("Anotações", nav) }) { inner -> NotesScreen(app, nav, Modifier.padding(inner)) }
            Detail.Ai -> AiScreen(app, nav)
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
        Tab.Study -> ToolsScreen(app, nav, modifier)
        Tab.Settings -> SettingsScreen(app, modifier)
    }
}
