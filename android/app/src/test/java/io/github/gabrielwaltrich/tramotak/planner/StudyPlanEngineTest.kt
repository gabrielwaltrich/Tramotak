package io.github.gabrielwaltrich.tramotak.planner

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.CourseEntity
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.data.SyncRecorder
import io.github.gabrielwaltrich.tramotak.sync.HlcClock
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.LocalDate

@RunWith(RobolectricTestRunner::class)
class StudyPlanEngineTest {
    @Test fun `modo ritmo e modo data alvo distribuem aulas na ordem certa`() {
        val lessons = (1..6).map { PlannedLesson("a$it.mp4", 20.0) } // 120 min
        val start = LocalDate.of(2026, 11, 23) // segunda-feira
        val paced = StudyPlanEngine.buildPlan(lessons, PlanSettings(mode = "pace", minutesPerDay = 40, weekdays = listOf(1, 2, 3, 4, 5)), start)
        assertEquals(3, paced.days.size)
        assertEquals(listOf("a1.mp4", "a2.mp4"), paced.days[0].lessonRels)

        val byDate = StudyPlanEngine.buildPlan(lessons, PlanSettings(mode = "date", targetDate = "2026-11-26", weekdays = listOf(1, 2, 3, 4)), start)
        assertTrue(byDate.days.size in 3..4)
        assertEquals(6, byDate.days.sumOf { it.lessonRels.size })
    }

    @Test fun `plano salvo gera tarefas e conclui quando aulas terminam`() = runBlocking {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val db = Room.inMemoryDatabaseBuilder(ctx, AppDatabase::class.java).allowMainThreadQueries().build()
        val repo = Repository(db, SyncRecorder(db.sync(), HlcClock("aaaa")))
        val planner = PlannerRepository(db)
        db.library().putCourse(CourseEntity("local:c1", "DevOps", "auto", "dot", 1))
        db.library().putLessons(listOf(
            LessonEntity("local:c1", "01.mp4", null, "Aula 1", "video", 0, "f1", 10, "v1", 600.0),
            LessonEntity("local:c1", "02.mp4", null, "Aula 2", "video", 1, "f2", 10, "v1", 600.0),
        ))
        val (plan, res) = planner.savePlan("local:c1", PlanSettings(mode = "pace", minutesPerDay = 30), LocalDate.of(2026, 11, 23))
        assertNotNull(plan)
        assertEquals(1, res.days.size)
        val tasks = db.planner().tasksOfPlan(plan.id)
        assertEquals(1, tasks.size)
        assertEquals("todo", tasks[0].status)

        repo.setCompleted("local:c1", "01.mp4", true)
        repo.setCompleted("local:c1", "02.mp4", true)
        planner.syncCompletedPlanTasks("local:c1")
        assertEquals("done", db.planner().tasksOfPlan(plan.id)[0].status)
        db.close()
    }
}
