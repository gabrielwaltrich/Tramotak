package io.github.gabrielwaltrich.tramotak.planner

import kotlinx.serialization.Serializable
import java.time.DayOfWeek
import java.time.LocalDate
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Plano de estudos de um curso: distribui as aulas restantes pelos dias de estudo, até uma data-alvo (`date`)
 * ou num ritmo de minutos por dia (`pace`). Porta exata de `src/shared/studyPlan.ts`.
 */
@Serializable
data class PlanSettings(
    /** "date" ou "pace". */
    val mode: String = "pace",
    /** 'AAAA-MM-DD' no modo "date". */
    val targetDate: String? = null,
    val minutesPerDay: Int = 30,
    /** Dias da semana: 0 = domingo … 6 = sábado (igual ao JS Date.getDay()). */
    val weekdays: List<Int> = listOf(1, 2, 3, 4, 5),
    val speed: Double = 1.0,
    val autoReplan: Boolean = true,
)

data class PlanLessonInput(val relPath: String, val kind: String, val durationSec: Double?)
data class PlannedLesson(val relPath: String, val minutes: Double)
data class PlannedDay(val date: String, val lessonRels: List<String>, val minutes: Double)
data class PlanResult(
    val days: List<PlannedDay>,
    val totalMinutes: Double,
    val minutesPerDay: Double,
    val endDate: String?,
    val warning: String?,
)

object StudyPlanEngine {
    const val READING_MINUTES = 10.0
    const val UNKNOWN_VIDEO_MINUTES = 10.0
    const val HEAVY_MINUTES_PER_DAY = 240.0
    private const val MAX_PLAN_DAYS = 3 * 366
    private const val PACE_SLACK = 1.1

    val WEEKDAY_LABELS = listOf("Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb")

    /** Converte DayOfWeek (MON=1..SUN=7) para o padrão JS (0=Dom..6=Sáb). */
    fun jsWeekday(d: LocalDate): Int = if (d.dayOfWeek == DayOfWeek.SUNDAY) 0 else d.dayOfWeek.value

    fun formatDateBr(key: String): String {
        val p = key.split('-')
        return if (p.size == 3) "${p[2]}/${p[1]}/${p[0]}" else key
    }

    /** Mediana das durações conhecidas dos vídeos (para estimar os que ainda não foram medidos). */
    fun typicalVideoSeconds(lessons: List<PlanLessonInput>): Double {
        val known = lessons.filter { it.kind == "video" && (it.durationSec ?: 0.0) > 0.0 }.map { it.durationSec!! }.sorted()
        if (known.isEmpty()) return UNKNOWN_VIDEO_MINUTES * 60.0
        val mid = known.size / 2
        return if (known.size % 2 == 1) known[mid] else (known[mid - 1] + known[mid]) / 2.0
    }

    fun lessonMinutes(lesson: PlanLessonInput, typicalSec: Double, speed: Double): Double {
        if (lesson.kind != "video") return if ((lesson.durationSec ?: 0.0) > 0.0) lesson.durationSec!! / 60.0 else READING_MINUTES
        val sec = if ((lesson.durationSec ?: 0.0) > 0.0) lesson.durationSec!! else typicalSec
        return sec / 60.0 / speed.coerceIn(0.5, 3.0)
    }

    fun studyDates(from: LocalDate, to: LocalDate, weekdays: List<Int>): List<String> {
        val allowed = weekdays.toSet().ifEmpty { setOf(1, 2, 3, 4, 5) }
        val out = mutableListOf<String>()
        var d = from
        var i = 0
        while (!d.isAfter(to) && i < MAX_PLAN_DAYS) {
            if (jsWeekday(d) in allowed) out += d.toString()
            d = d.plusDays(1)
            i++
        }
        return out
    }

    fun buildPlan(lessons: List<PlannedLesson>, settings: PlanSettings, start: LocalDate): PlanResult {
        val totalMinutes = lessons.sumOf { it.minutes }
        if (lessons.isEmpty()) return PlanResult(emptyList(), 0.0, 0.0, null, null)
        val allowed = settings.weekdays.filter { it in 0..6 }.toSet().ifEmpty { setOf(1, 2, 3, 4, 5) }

        if (settings.mode == "date" && !settings.targetDate.isNullOrBlank()) {
            val target = runCatching { LocalDate.parse(settings.targetDate) }.getOrNull()
            if (target != null && !target.isBefore(start)) {
                val dates = studyDates(start, target, allowed.toList())
                if (dates.isNotEmpty()) {
                    val perDay = totalMinutes / dates.size
                    val days = mutableListOf<MutablePair>()
                    var elapsed = 0.0
                    for (l in lessons) {
                        val idx = if (perDay > 0) min(dates.size - 1, floor((elapsed + l.minutes / 2.0) / perDay).toInt()) else 0
                        elapsed += l.minutes
                        val date = dates[idx]
                        val cur = days.lastOrNull()
                        if (cur == null || cur.date != date) days += MutablePair(date, mutableListOf(l.relPath), l.minutes)
                        else { cur.rels += l.relPath; cur.minutes += l.minutes }
                    }
                    val warn = if (perDay > HEAVY_MINUTES_PER_DAY) {
                        "São cerca de ${perDay.roundToInt()} min por dia de estudo. Que tal uma data mais distante ou mais dias na semana?"
                    } else null
                    val planned = days.map { PlannedDay(it.date, it.rels, it.minutes) }
                    return PlanResult(planned, totalMinutes, perDay, planned.last().date, warn)
                }
            }
            val paced = buildPlan(lessons, settings.copy(mode = "pace"), start)
            return paced.copy(warning = "Não há dias de estudo até ${formatDateBr(settings.targetDate)}. Distribuído em ${settings.minutesPerDay} min/dia.")
        }

        // Modo ritmo (minutos por dia, com 10% de folga; aula maior que o dia fica sozinha).
        val cap = settings.minutesPerDay.coerceIn(5, 720) * PACE_SLACK
        val days = mutableListOf<PlannedDay>()
        var cursor = start
        fun nextStudyDate(): String {
            var guard = 0
            while (jsWeekday(cursor) !in allowed && guard < 14) { cursor = cursor.plusDays(1); guard++ }
            val out = cursor.toString()
            cursor = cursor.plusDays(1)
            return out
        }
        var curRels = mutableListOf<String>()
        var curMin = 0.0
        for (l in lessons) {
            if (curRels.isNotEmpty() && curMin + l.minutes > cap) {
                days += PlannedDay(nextStudyDate(), curRels, curMin)
                curRels = mutableListOf()
                curMin = 0.0
            }
            curRels += l.relPath
            curMin += l.minutes
        }
        if (curRels.isNotEmpty()) days += PlannedDay(nextStudyDate(), curRels, curMin)
        val avg = if (days.isEmpty()) 0.0 else totalMinutes / days.size
        return PlanResult(days, totalMinutes, avg, days.lastOrNull()?.date, null)
    }

    /** Previsão de término pelo ritmo real dos últimos 14 dias. */
    fun forecastEndDate(remainingMinutes: Double, studiedMinutesLast14Days: Double, today: LocalDate = LocalDate.now()): String? {
        if (remainingMinutes <= 0.0 || studiedMinutesLast14Days < 5.0) return null
        val dailyAvg = studiedMinutesLast14Days / 14.0
        val daysNeeded = kotlin.math.ceil(remainingMinutes / dailyAvg).toLong().coerceAtMost(3650)
        return today.plusDays(daysNeeded).toString()
    }

    private class MutablePair(val date: String, val rels: MutableList<String>, var minutes: Double)
}
