package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.data.TaskEntity
import io.github.gabrielwaltrich.tramotak.notifications.ReminderScheduler
import io.github.gabrielwaltrich.tramotak.planner.PlanResult
import io.github.gabrielwaltrich.tramotak.planner.PlanSettings
import io.github.gabrielwaltrich.tramotak.planner.StudyPlanEngine
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt

@Composable
fun PlannerScreen(app: TramotakApp, nav: Nav, preselectCourseId: String? = null) {
    val planner = app.planner
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val tasks by planner.tasks.collectAsState(emptyList())
    val plans by planner.plans.collectAsState(emptyList())
    val courses by app.repo.courses.collectAsState(emptyList())
    val courseMap = remember(courses) { courses.associateBy { it.rootId } }

    var tabIdx by remember { mutableIntStateOf(if (preselectCourseId != null) 2 else 0) }
    var addingTask by remember { mutableStateOf(false) }
    var planCourse by remember { mutableStateOf<CourseEntity?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        val n = planner.replanOverdue()
        if (n > 0) notice = "$n plano(s) atrasado(s) replanejado(s) automaticamente."
        if (preselectCourseId != null) planCourse = app.repo.course(preselectCourseId)
    }

    val todayStr = remember { LocalDate.now().toString() }

    Scaffold(
        topBar = { BackBar("Planner e Planos de Estudo", nav) },
        floatingActionButton = {
            if (tabIdx < 2) FloatingActionButton(onClick = { addingTask = true }) { Icon(Icons.Filled.Add, contentDescription = "Nova tarefa") }
        },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            TabRow(selectedTabIndex = tabIdx) {
                Tab(selected = tabIdx == 0, onClick = { tabIdx = 0 }, text = { Text("Tarefas") })
                Tab(selected = tabIdx == 1, onClick = { tabIdx = 1 }, text = { Text("Calendário") })
                Tab(selected = tabIdx == 2, onClick = { tabIdx = 2 }, text = { Text("Planos") })
            }
            notice?.let { Text(it, Modifier.padding(16.dp, 8.dp), color = MaterialTheme.colorScheme.primary) }
            when (tabIdx) {
                0 -> {
                    val active = tasks.filter { it.status != "done" }
                    val completed = tasks.filter { it.status == "done" }
                    if (tasks.isEmpty()) Empty("Nenhuma tarefa ainda. Toque em + para criar ou monte um plano de estudos na aba Planos.")
                    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(active, key = { it.id }) { t -> TaskRow(t, todayStr, onToggle = { scope.launch { planner.setTaskStatus(t.id, "done") } }, onDelete = { scope.launch { planner.deleteTask(t.id) } }) }
                        if (completed.isNotEmpty()) {
                            item { Text("Concluídas (${completed.size})", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp)) }
                            items(completed.take(30), key = { it.id }) { t -> TaskRow(t, todayStr, onToggle = { scope.launch { planner.setTaskStatus(t.id, "todo") } }, onDelete = { scope.launch { planner.deleteTask(t.id) } }) }
                        }
                    }
                }
                1 -> {
                    val grouped = tasks.filter { it.dueDate != null }.groupBy { it.dueDate!! }.toSortedMap()
                    if (grouped.isEmpty()) Empty("Nenhuma tarefa com data definida.")
                    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        grouped.forEach { (date, list) ->
                            item(key = "d-$date") {
                                val label = if (date == todayStr) "Hoje (${StudyPlanEngine.formatDateBr(date)})" else StudyPlanEngine.formatDateBr(date)
                                Text(label, style = MaterialTheme.typography.titleSmall, color = if (date < todayStr) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
                            }
                            items(list, key = { it.id }) { t -> TaskRow(t, todayStr, onToggle = { scope.launch { planner.setTaskStatus(t.id, if (t.status == "done") "todo" else "done") } }, onDelete = { scope.launch { planner.deleteTask(t.id) } }) }
                        }
                    }
                }
                2 -> {
                    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (courses.isEmpty()) item { Empty("Importe um curso primeiro para montar um plano de estudos.") }
                        items(courses, key = { it.rootId }) { c ->
                            val plan = plans.firstOrNull { it.courseId == c.rootId }
                            val planTasks = tasks.filter { it.planId == plan?.id }
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(c.title, style = MaterialTheme.typography.titleMedium)
                                    if (plan == null) {
                                        Text("Sem plano de estudos ativo.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Button(onClick = { planCourse = c }) { Text("Criar plano") }
                                    } else {
                                        val cfg = planner.parseSettings(plan.settingsJson)
                                        val doneDays = planTasks.count { it.status == "done" }
                                        val lastDate = planTasks.mapNotNull { it.dueDate }.maxOrNull()
                                        Text(
                                            (if (cfg.mode == "date" && cfg.targetDate != null) "Meta: ${StudyPlanEngine.formatDateBr(cfg.targetDate)}" else "Ritmo: ${cfg.minutesPerDay} min/dia") +
                                                " · $doneDays/${planTasks.size} dia(s)" +
                                                (lastDate?.let { " · término ${StudyPlanEngine.formatDateBr(it)}" } ?: ""),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(onClick = {
                                                scope.launch {
                                                    val (_, r) = planner.savePlan(c.rootId, cfg)
                                                    notice = "Plano replanejado: ${r.days.size} dia(s) até ${r.endDate?.let(StudyPlanEngine::formatDateBr) ?: "-"}."
                                                }
                                            }) { Icon(Icons.Filled.Refresh, null); Text(" Replanejar") }
                                            OutlinedButton(onClick = { planCourse = c }) { Text("Editar") }
                                            TextButton(onClick = { scope.launch { planner.deletePlan(plan.id); notice = "Plano removido." } }) { Text("Remover") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (addingTask) {
        var title by remember { mutableStateOf("") }
        var notes by remember { mutableStateOf("") }
        var due by remember { mutableStateOf(todayStr) }
        var reminder by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { addingTask = false },
            title = { Text("Nova tarefa") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("Título") }, singleLine = true)
                    OutlinedTextField(notes, { notes = it }, label = { Text("Notas (opcional)") }, minLines = 2)
                    OutlinedTextField(due, { due = it }, label = { Text("Data (AAAA-MM-DD)") }, singleLine = true)
                    OutlinedTextField(reminder, { reminder = it }, label = { Text("Lembrete HH:mm (opcional)") }, singleLine = true, placeholder = { Text("19:30") })
                }
            },
            confirmButton = {
                TextButton(enabled = title.isNotBlank(), onClick = {
                    scope.launch {
                        val saved = planner.addTask(title, notes, due, null, reminder)
                        val d = runCatching { LocalDate.parse(due) }.getOrNull()
                        val hm = reminder.split(':')
                        if (d != null && hm.size == 2) {
                            val h = hm[0].toIntOrNull(); val m = hm[1].toIntOrNull()
                            if (h != null && m != null && h in 0..23 && m in 0..59) {
                                val ms = d.atTime(h, m).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
                                if (ms > System.currentTimeMillis()) ReminderScheduler.scheduleTask(context, saved.id, saved.title, ms)
                            }
                        }
                    }
                    addingTask = false
                }) { Text("Salvar") }
            },
            dismissButton = { TextButton(onClick = { addingTask = false }) { Text("Cancelar") } },
        )
    }

    planCourse?.let { c ->
        StudyPlanDialog(
            course = c,
            planner = planner,
            onDismiss = { planCourse = null },
            onSave = { cfg ->
                scope.launch {
                    val (_, r) = planner.savePlan(c.rootId, cfg)
                    notice = "Plano criado: ${r.days.size} dia(s), ~${r.minutesPerDay.roundToInt()} min/dia."
                }
                planCourse = null
            },
        )
    }
}

@Composable
private fun TaskRow(t: TaskEntity, todayStr: String, onToggle: () -> Unit, onDelete: () -> Unit) {
    val done = t.status == "done"
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            IconButton(onClick = onToggle) {
                Icon(
                    if (done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                    contentDescription = if (done) "Desmarcar" else "Concluir",
                    tint = if (done) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Column(Modifier.weight(1f)) {
                Text(t.title, style = MaterialTheme.typography.bodyLarge)
                val meta = buildList {
                    t.dueDate?.let { add(if (it == todayStr) "Hoje" else StudyPlanEngine.formatDateBr(it)) }
                    t.reminderTime?.let { add("⏰ $it") }
                    if (t.notes.isNotBlank()) add(t.notes)
                }.joinToString(" · ")
                if (meta.isNotEmpty()) Text(meta, style = MaterialTheme.typography.labelSmall, color = if (!done && t.dueDate != null && t.dueDate < todayStr) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, contentDescription = "Apagar tarefa") }
        }
    }
}

@Composable
private fun StudyPlanDialog(
    course: CourseEntity,
    planner: io.github.gabrielwaltrich.tramotak.planner.PlannerRepository,
    onDismiss: () -> Unit,
    onSave: (PlanSettings) -> Unit,
) {
    var mode by remember { mutableStateOf("pace") }
    var minutes by remember { mutableStateOf("45") }
    var targetDate by remember { mutableStateOf(LocalDate.now().plusDays(30).toString()) }
    var weekdays by remember { mutableStateOf(setOf(1, 2, 3, 4, 5)) }
    var speed by remember { mutableStateOf(1.0) }
    var preview by remember { mutableStateOf<PlanResult?>(null) }

    val cfg = PlanSettings(
        mode = mode,
        targetDate = targetDate.takeIf { mode == "date" },
        minutesPerDay = (minutes.toIntOrNull() ?: 30).coerceIn(5, 720),
        weekdays = weekdays.sorted().ifEmpty { listOf(1, 2, 3, 4, 5) },
        speed = speed,
    )
    LaunchedEffect(mode, minutes, targetDate, weekdays, speed) {
        preview = planner.previewPlan(course.rootId, cfg)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Plano: ${course.title}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = mode == "pace", onClick = { mode = "pace" }, label = { Text("Minutos/dia") })
                    FilterChip(selected = mode == "date", onClick = { mode = "date" }, label = { Text("Data-alvo") })
                }
                if (mode == "pace") OutlinedTextField(minutes, { minutes = it.filter(Char::isDigit) }, label = { Text("Minutos por dia") }, singleLine = true)
                else OutlinedTextField(targetDate, { targetDate = it }, label = { Text("Terminar até (AAAA-MM-DD)") }, singleLine = true)
                Text("Dias da semana", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    StudyPlanEngine.WEEKDAY_LABELS.forEachIndexed { i, lbl ->
                        FilterChip(
                            selected = i in weekdays,
                            onClick = { weekdays = if (i in weekdays && weekdays.size > 1) weekdays - i else weekdays + i },
                            label = { Text(lbl.take(1)) },
                        )
                    }
                }
                preview?.let { p ->
                    Text(
                        "Prévia: ${p.days.size} dia(s) · ~${p.minutesPerDay.roundToInt()} min/dia · término ${p.endDate?.let(StudyPlanEngine::formatDateBr) ?: "-"}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    p.warning?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error) }
                }
            }
        },
        confirmButton = { TextButton(enabled = (preview?.days?.size ?: 0) > 0, onClick = { onSave(cfg) }) { Text("Salvar plano") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}
