package io.github.gabrielwaltrich.tramotak.study

import io.github.gabrielwaltrich.tramotak.data.StudySessionEntity
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.max

/**
 * Cálculos de progresso, meta diária, sequência (streak), mapa de atividade e últimos 30 dias.
 * Porta exata de `src/shared/streak.ts` e `src/shared/progress.ts`.
 */
object ProgressEngine {
    /** Segundos mínimos de estudo para um dia contar na sequência. */
    const val STREAK_MIN_SECONDS = 60

    data class Streak(val current: Int, val todayDone: Boolean, val best: Int)
    data class DayPoint(val date: LocalDate, val key: String, val seconds: Int, val minutes: Int)

    fun dayKey(date: LocalDate): String = "%04d-%02d-%02d".format(date.year, date.monthValue, date.dayOfMonth)

    fun dayKeyOfEpoch(epochSec: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        dayKey(Instant.ofEpochSecond(epochSec).atZone(zone).toLocalDate())

    /** Soma os segundos estudados por dia local (`AAAA-MM-DD`). */
    fun secondsByDay(sessions: List<StudySessionEntity>, zone: ZoneId = ZoneId.systemDefault()): Map<String, Int> {
        val out = mutableMapOf<String, Int>()
        for (s in sessions) {
            if (s.seconds <= 0) continue
            val k = dayKeyOfEpoch(s.startedAt, zone)
            out[k] = (out[k] ?: 0) + s.seconds
        }
        return out
    }

    /** Calcula a sequência atual e a melhor sequência a partir dos dias com ≥ [STREAK_MIN_SECONDS]. */
    fun computeStreak(secondsPerDay: Map<String, Int>, today: LocalDate = LocalDate.now()): Streak {
        val active = secondsPerDay.filterValues { it >= STREAK_MIN_SECONDS }.keys
        return computeStreakFromDays(active, today)
    }

    fun computeStreakFromDays(activeDays: Set<String>, today: LocalDate = LocalDate.now()): Streak {
        val todayDone = dayKey(today) in activeDays
        var cursor = if (todayDone) today else today.minusDays(1)
        var current = 0
        while (dayKey(cursor) in activeDays) {
            current++
            cursor = cursor.minusDays(1)
        }
        var best = 0
        for (key in activeDays) {
            val start = runCatching { LocalDate.parse(key) }.getOrNull() ?: continue
            if (dayKey(start.minusDays(1)) in activeDays) continue
            var len = 0
            var day = start
            while (dayKey(day) in activeDays) {
                len++
                day = day.plusDays(1)
            }
            best = max(best, len)
        }
        return Streak(current = current, todayDone = todayDone, best = max(best, current))
    }

    /** Últimos [days] dias até [today] (inclusive), em ordem cronológica. */
    fun lastDays(secondsPerDay: Map<String, Int>, days: Int = 30, today: LocalDate = LocalDate.now()): List<DayPoint> {
        return (days - 1 downTo 0).map { offset ->
            val d = today.minusDays(offset.toLong())
            val k = dayKey(d)
            val sec = secondsPerDay[k] ?: 0
            DayPoint(d, k, sec, sec / 60)
        }
    }

    /** Mapa de atividade em grade de [weeks] semanas (cada semana = 7 dias, domingo a sábado). */
    fun heatmapWeeks(secondsPerDay: Map<String, Int>, weeks: Int = 16, today: LocalDate = LocalDate.now()): List<List<DayPoint>> {
        val totalDays = weeks * 7
        val start = today.minusDays((totalDays - 1).toLong())
        val all = (0 until totalDays).map { i ->
            val d = start.plusDays(i.toLong())
            val k = dayKey(d)
            val sec = secondsPerDay[k] ?: 0
            DayPoint(d, k, sec, sec / 60)
        }
        return all.chunked(7)
    }

    /** Nível de intensidade (0 a 4) para colorir o mapa de atividade em relação à meta diária. */
    fun intensityLevel(minutes: Int, goalMinutes: Int): Int {
        if (minutes <= 0) return 0
        val g = max(5, goalMinutes)
        return when {
            minutes >= g -> 4
            minutes >= g * 0.66 -> 3
            minutes >= g * 0.33 -> 2
            else -> 1
        }
    }
}
