package io.github.gabrielwaltrich.tramotak.study

import io.github.gabrielwaltrich.tramotak.data.StudySessionEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneOffset

class ProgressEngineTest {
    @Test fun `calcula sequencia atual, melhor e dia em risco`() {
        val today = LocalDate.of(2026, 11, 20)
        val active = setOf("2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-18", "2026-11-19")
        val s1 = ProgressEngine.computeStreakFromDays(active, today)
        assertEquals(2, s1.current)
        assertFalse(s1.todayDone)
        assertEquals(4, s1.best)

        val s2 = ProgressEngine.computeStreakFromDays(active + "2026-11-20", today)
        assertEquals(3, s2.current)
        assertTrue(s2.todayDone)
        assertEquals(4, s2.best)
    }

    @Test fun `agrupa sessoes por dia e gera mapa de 16 semanas e 30 dias`() {
        val today = LocalDate.of(2026, 11, 20)
        val t1 = today.atTime(10, 0).toEpochSecond(ZoneOffset.UTC)
        val t2 = today.minusDays(1).atTime(14, 0).toEpochSecond(ZoneOffset.UTC)
        val sessions = listOf(
            StudySessionEntity("s1", null, null, t1, t1 + 900, 900, "video"),
            StudySessionEntity("s2", null, null, t1 + 1000, t1 + 1900, 900, "flashcards"),
            StudySessionEntity("s3", null, null, t2, t2 + 30, 30, "video"), // abaixo de 60 s: não entra na sequência
        )
        val byDay = ProgressEngine.secondsByDay(sessions, ZoneOffset.UTC)
        assertEquals(1800, byDay["2026-11-20"])
        val streak = ProgressEngine.computeStreak(byDay, today)
        assertEquals(1, streak.current)
        assertEquals(30, ProgressEngine.lastDays(byDay, 30, today).size)
        assertEquals(16, ProgressEngine.heatmapWeeks(byDay, 16, today).size)
        assertEquals(4, ProgressEngine.intensityLevel(30, 30))
        assertEquals(0, ProgressEngine.intensityLevel(0, 30))
    }
}
