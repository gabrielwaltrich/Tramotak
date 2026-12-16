package io.github.gabrielwaltrich.tramotak.pomodoro

import kotlinx.serialization.Serializable
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pomodoro: blocos de foco e pausas. Porta fiel de `src/shared/pomodoro.ts`.
 * Tempos em milissegundos (epoch ms), como `System.currentTimeMillis()`.
 */
enum class PomodoroPhase(val wire: String, val label: String) {
    FOCUS("focus", "Foco"),
    SHORT("short", "Pausa curta"),
    LONG("long", "Pausa longa");

    companion object {
        fun of(s: String) = entries.firstOrNull { it.wire == s } ?: FOCUS
    }
}

@Serializable
data class PomodoroSettings(
    val focusMinutes: Int = 25,
    val shortBreakMinutes: Int = 5,
    val longBreakMinutes: Int = 15,
    val longBreakEvery: Int = 4,
    val autoStartBreaks: Boolean = true,
    val autoStartFocus: Boolean = false,
    val notify: Boolean = true,
) {
    fun normalized() = copy(
        focusMinutes = focusMinutes.coerceIn(5, 120),
        shortBreakMinutes = shortBreakMinutes.coerceIn(1, 30),
        longBreakMinutes = longBreakMinutes.coerceIn(5, 60),
        longBreakEvery = longBreakEvery.coerceIn(2, 8),
    )
}

@Serializable
data class PomodoroState(
    val phase: String = "focus",
    val running: Boolean = false,
    val endsAt: Long? = null,
    val remainingMs: Long = 25 * 60_000L,
    val cycle: Int = 0,
    val segmentStart: Long? = null,
    val todayDay: String = "",
    val todayBlocks: Int = 0,
) {
    val phaseEnum: PomodoroPhase get() = PomodoroPhase.of(phase)
}

data class PhaseEnd(val ended: PomodoroPhase, val next: PomodoroPhase)
data class MeasuredInterval(val startedAtSec: Long, val endedAtSec: Long, val seconds: Int)

object PomodoroEngine {
    fun phaseMs(phase: PomodoroPhase, s: PomodoroSettings): Long = when (phase) {
        PomodoroPhase.FOCUS -> s.focusMinutes * 60_000L
        PomodoroPhase.SHORT -> s.shortBreakMinutes * 60_000L
        PomodoroPhase.LONG -> s.longBreakMinutes * 60_000L
    }

    fun initialState(s: PomodoroSettings, day: String) = PomodoroState(
        phase = PomodoroPhase.FOCUS.wire,
        running = false,
        endsAt = null,
        remainingMs = phaseMs(PomodoroPhase.FOCUS, s),
        cycle = 0,
        segmentStart = null,
        todayDay = day,
        todayBlocks = 0,
    )

    fun remaining(state: PomodoroState, nowMs: Long): Long =
        if (state.running && state.endsAt != null) max(0L, state.endsAt - nowMs) else state.remainingMs

    fun start(state: PomodoroState, nowMs: Long): PomodoroState {
        if (state.running) return state
        return state.copy(
            running = true,
            endsAt = nowMs + state.remainingMs,
            segmentStart = if (state.phaseEnum == PomodoroPhase.FOCUS) nowMs else null,
        )
    }

    fun pause(state: PomodoroState, nowMs: Long): PomodoroState {
        if (!state.running) return state
        return state.copy(
            running = false,
            endsAt = null,
            remainingMs = remaining(state, nowMs),
            segmentStart = null,
        )
    }

    fun reset(state: PomodoroState, s: PomodoroSettings): PomodoroState =
        initialState(s, state.todayDay).copy(todayBlocks = state.todayBlocks)

    fun nextPhase(phase: PomodoroPhase, cycle: Int, s: PomodoroSettings): PomodoroPhase {
        if (phase != PomodoroPhase.FOCUS) return PomodoroPhase.FOCUS
        return if (cycle > 0 && cycle % s.longBreakEvery == 0) PomodoroPhase.LONG else PomodoroPhase.SHORT
    }

    fun advance(state: PomodoroState, s: PomodoroSettings, nowMs: Long, completed: Boolean, day: String): Pair<PomodoroState, PhaseEnd> {
        val prevBlocks = if (state.todayDay == day) state.todayBlocks else 0
        val currentPhase = state.phaseEnum
        val focusDone = currentPhase == PomodoroPhase.FOCUS && completed
        val nextCycle = when {
            currentPhase == PomodoroPhase.LONG -> 0
            focusDone -> state.cycle + 1
            else -> state.cycle
        }
        val next = if (currentPhase == PomodoroPhase.FOCUS) {
            if (completed) nextPhase(PomodoroPhase.FOCUS, nextCycle, s) else PomodoroPhase.SHORT
        } else PomodoroPhase.FOCUS
        val auto = completed && if (next == PomodoroPhase.FOCUS) s.autoStartFocus else s.autoStartBreaks
        val base = PomodoroState(
            phase = next.wire,
            running = false,
            endsAt = null,
            remainingMs = phaseMs(next, s),
            cycle = nextCycle,
            segmentStart = null,
            todayDay = day,
            todayBlocks = prevBlocks + if (focusDone) 1 else 0,
        )
        return (if (auto) start(base, nowMs) else base) to PhaseEnd(currentPhase, next)
    }

    fun applySettings(state: PomodoroState, before: PomodoroSettings, after: PomodoroSettings): PomodoroState {
        if (state.running || state.remainingMs != phaseMs(state.phaseEnum, before)) return state
        return state.copy(remainingMs = phaseMs(state.phaseEnum, after))
    }

    /** Tempo de foco que ainda não foi medido pelo app (vídeo/PDF/flashcards), evitando contagem dupla. */
    fun focusCredit(segmentStartMs: Long, segmentEndMs: Long, measured: List<MeasuredInterval>): Int {
        val from = segmentStartMs / 1000.0
        val to = segmentEndMs / 1000.0
        val total = max(0.0, to - from)
        var inside = 0.0
        for (m in measured) {
            val overlap = min(to, m.endedAtSec.toDouble()) - max(from, m.startedAtSec.toDouble())
            if (overlap <= 0.0) continue
            val span = max(1.0, (m.endedAtSec - m.startedAtSec).toDouble())
            inside += min(overlap, m.seconds * (overlap / span))
        }
        return max(0, (total - inside).roundToInt())
    }

    fun formatTimer(ms: Long): String {
        val total = ceil(max(0L, ms) / 1000.0).toInt()
        return "%02d:%02d".format(total / 60, total % 60)
    }
}
