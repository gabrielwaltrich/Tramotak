package io.github.gabrielwaltrich.tramotak.planner

import androidx.room.withTransaction
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.PlanLessonEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.data.StudyPlanEntity
import io.github.gabrielwaltrich.tramotak.data.TaskEntity
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.LocalDate
import kotlin.math.roundToInt

/** Tarefas do Planner e Planos de estudo por curso (P5). */
class PlannerRepository(
    private val db: AppDatabase,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    private val dao get() = db.planner()
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    val tasks: Flow<List<TaskEntity>> get() = dao.tasks()
    val plans: Flow<List<StudyPlanEntity>> get() = dao.plans()

    suspend fun addTask(title: String, notes: String = "", dueDate: String? = null, courseId: String? = null, reminderTime: String? = null): TaskEntity {
        val t = now()
        val task = TaskEntity(
            id = Repository.newId(),
            title = title.trim(),
            notes = notes.trim(),
            dueDate = dueDate?.takeIf { it.isNotBlank() },
            status = "todo",
            courseId = courseId,
            reminderTime = reminderTime?.takeIf { it.isNotBlank() },
            createdAt = t,
            updatedAt = t,
        )
        dao.putTask(task)
        return task
    }

    suspend fun setTaskStatus(id: String, status: String) {
        val cur = dao.task(id) ?: return
        dao.putTask(cur.copy(status = status, updatedAt = now()))
    }

    suspend fun deleteTask(id: String) = db.withTransaction {
        dao.clearTaskLessons(id)
        dao.deleteTask(id)
    }

    fun parseSettings(settingsJson: String): PlanSettings =
        runCatching { json.decodeFromString<PlanSettings>(settingsJson) }.getOrDefault(PlanSettings())

    /** Prévia do plano de estudos sem gravar no banco. */
    suspend fun previewPlan(courseId: String, settings: PlanSettings, start: LocalDate = LocalDate.now()): PlanResult {
        val lessons = db.library().lessons(courseId)
        val completed = db.study().progressOfCourseOnce(courseId)
        val remaining = lessons.filter { it.relPath !in completed }
        val inputs = lessons.map { PlanLessonInput(it.relPath, it.kind, it.durationSec) }
        val typical = StudyPlanEngine.typicalVideoSeconds(inputs)
        val plannedInputs = remaining.map { l ->
            PlannedLesson(l.relPath, StudyPlanEngine.lessonMinutes(PlanLessonInput(l.relPath, l.kind, l.durationSec), typical, settings.speed))
        }
        return StudyPlanEngine.buildPlan(plannedInputs, settings, start)
    }

    /** Cria ou substitui o plano de estudos de um curso e gera uma tarefa no Planner por dia planejado. */
    suspend fun savePlan(courseId: String, settings: PlanSettings, start: LocalDate = LocalDate.now()): Pair<StudyPlanEntity, PlanResult> {
        val course = db.library().course(courseId) ?: throw IllegalStateException("Curso não encontrado")
        val result = previewPlan(courseId, settings, start)
        val t = now()
        var savedPlan: StudyPlanEntity? = null
        db.withTransaction {
            val existing = dao.planOfCourse(courseId)
            val planId = existing?.id ?: Repository.newId()
            if (existing != null) {
                dao.deletePendingPlanTasks(planId)
                dao.clearPlanLessons(planId)
            }
            val plan = StudyPlanEntity(planId, courseId, json.encodeToString(settings), existing?.createdAt ?: t, t)
            dao.putPlan(plan)
            val allPlanLessons = mutableListOf<PlanLessonEntity>()
            result.days.forEachIndexed { idx, day ->
                val taskId = Repository.newId()
                val title = "${course.title} · Dia ${idx + 1} (${day.lessonRels.size} aula${if (day.lessonRels.size == 1) "" else "s"}, ~${day.minutes.roundToInt()} min)"
                dao.putTask(TaskEntity(taskId, title, "", day.date, "todo", planId, courseId, null, t + idx, t + idx))
                day.lessonRels.forEachIndexed { pos, rel ->
                    allPlanLessons += PlanLessonEntity(planId, taskId, courseId, rel, pos)
                }
            }
            if (allPlanLessons.isNotEmpty()) dao.putPlanLessons(allPlanLessons)
            savedPlan = plan
        }
        return savedPlan!! to result
    }

    suspend fun deletePlan(planId: String) = db.withTransaction {
        dao.clearPlanLessons(planId)
        dao.deleteTasksOfPlan(planId)
        dao.deletePlan(planId)
    }

    /** Marca como concluídas as tarefas de plano cujas aulas já foram todas concluídas. */
    suspend fun syncCompletedPlanTasks(courseId: String) {
        val plan = dao.planOfCourse(courseId) ?: return
        val completed = db.study().progressOfCourseOnce(courseId)
        val tasks = dao.tasksOfPlan(plan.id)
        for (task in tasks) {
            if (task.status == "done") continue
            val rels = dao.lessonsOfTask(task.id).map { it.lessonRel }
            if (rels.isNotEmpty() && rels.all { it in completed }) {
                dao.putTask(task.copy(status = "done", updatedAt = now()))
            }
        }
    }

    /** Replaneja automaticamente planos com `autoReplan = true` que tenham tarefas pendentes em datas passadas. */
    suspend fun replanOverdue(today: LocalDate = LocalDate.now()): Int {
        val todayStr = today.toString()
        var replanned = 0
        val allPlans = db.library().allCoursesSnapshot().mapNotNull { dao.planOfCourse(it.rootId) }
        for (plan in allPlans) {
            val cfg = parseSettings(plan.settingsJson)
            if (!cfg.autoReplan) continue
            val overdue = dao.tasksOfPlan(plan.id).any { it.status != "done" && it.dueDate != null && it.dueDate < todayStr }
            if (overdue) {
                savePlan(plan.courseId, cfg, today)
                replanned++
            }
        }
        return replanned
    }

    private suspend fun io.github.gabrielwaltrich.tramotak.data.StudyDao.progressOfCourseOnce(courseId: String): Set<String> {
        val out = mutableSetOf<String>()
        for (l in db.library().lessons(courseId)) {
            if (progress(courseId, l.relPath)?.completedAt != null) out += l.relPath
        }
        return out
    }
}
