package io.github.gabrielwaltrich.tramotak.pomodoro

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PomodoroEngineTest {
    @Test fun `ciclo completo foco pausa curta e pausa longa`() {
        val cfg = PomodoroSettings(focusMinutes = 25, shortBreakMinutes = 5, longBreakMinutes = 15, longBreakEvery = 2, autoStartBreaks = true, autoStartFocus = false)
        var st = PomodoroEngine.initialState(cfg, "2026-11-20")
        assertEquals("25:00", PomodoroEngine.formatTimer(st.remainingMs))

        st = PomodoroEngine.start(st, 1_000_000L)
        assertTrue(st.running)
        assertEquals(25 * 60_000L, PomodoroEngine.remaining(st, 1_000_000L))

        val (afterFocus1, end1) = PomodoroEngine.advance(st, cfg, 2_500_000L, completed = true, day = "2026-11-20")
        assertEquals(PomodoroPhase.FOCUS, end1.ended)
        assertEquals(PomodoroPhase.SHORT, end1.next)
        assertTrue(afterFocus1.running)
        assertEquals(1, afterFocus1.cycle)
        assertEquals(1, afterFocus1.todayBlocks)

        val (afterBreak1, _) = PomodoroEngine.advance(afterFocus1, cfg, 2_800_000L, completed = true, day = "2026-11-20")
        assertEquals(PomodoroPhase.FOCUS, afterBreak1.phaseEnum)
        assertFalse(afterBreak1.running)

        val (afterFocus2, end2) = PomodoroEngine.advance(PomodoroEngine.start(afterBreak1, 3_000_000L), cfg, 4_500_000L, completed = true, day = "2026-11-20")
        assertEquals(PomodoroPhase.LONG, end2.next)
        assertEquals(2, afterFocus2.todayBlocks)
    }

    @Test fun `focusCredit desconta tempo ja medido sem duplicar`() {
        val startMs = 1_000_000L
        val endMs = 1_600_000L // 600 s de foco
        val measured = listOf(MeasuredInterval(1050, 1250, 200)) // 200 s de vídeo dentro do bloco
        assertEquals(400, PomodoroEngine.focusCredit(startMs, endMs, measured))
    }
}
