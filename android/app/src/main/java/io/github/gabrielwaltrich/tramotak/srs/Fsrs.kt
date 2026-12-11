package io.github.gabrielwaltrich.tramotak.srs

import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** Porta de `src/shared/srs.ts` (FSRS-6). Os mesmos números do desktop; ver SrsVectorsTest. */
enum class CardState { NEW, LEARNING, REVIEW, RELEARNING;
    val wire: String get() = name.lowercase()
    companion object { fun of(s: String) = entries.firstOrNull { it.wire == s } ?: NEW }
}

data class Scheduling(
    val state: CardState = CardState.NEW,
    val step: Int = 0,
    val intervalDays: Int = 0,
    val due: Long = 0,
    val reps: Int = 0,
    val lapses: Int = 0,
    val lastReviewAt: Long? = null,
    val stability: Double? = null,
    val difficulty: Double? = null,
)

data class Memory(val stability: Double, val difficulty: Double)

data class DeckOptions(
    val desiredRetention: Double = 0.9,
    val newPerDay: Int = 20,
    val reviewsPerDay: Int = 200,
    val learningStepsMin: List<Double> = listOf(1.0, 10.0),
    val relearningStepsMin: List<Double> = listOf(10.0),
    val maxIntervalDays: Int = 36500,
)

object Fsrs {
    private val w = doubleArrayOf(
        0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483,
        0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
    )
    private val DECAY = -w[20]
    private val FACTOR = 0.9.pow(1 / DECAY) - 1
    private const val S_MIN = 0.001
    private const val S_MAX = 36500.0
    private const val MINUTE = 60L
    private const val DAY = 86_400L

    private fun clamp(v: Double, lo: Double, hi: Double) = min(hi, max(lo, v))
    private fun clampI(v: Int, lo: Int, hi: Int) = min(hi, max(lo, v))
    /** Math.round do JavaScript (meio para cima), que difere de roundToInt só nos negativos. */
    private fun jsRound(v: Double): Long = Math.floor(v + 0.5).toLong()

    fun retrievability(elapsedDays: Double, stability: Double) = (1 + FACTOR * max(0.0, elapsedDays) / stability).pow(DECAY)
    fun intervalFor(stability: Double, retention: Double) = (stability / FACTOR) * (retention.pow(1 / DECAY) - 1)

    private fun initStability(g: Int) = max(w[g - 1], 0.1)
    private fun initDifficulty(g: Int) = w[4] - exp((g - 1) * w[5]) + 1

    private fun nextDifficulty(d: Double, g: Int): Double {
        val delta = -w[6] * (g - 3)
        val damped = d + delta * (10 - d) / 9
        return clamp(w[7] * initDifficulty(4) + (1 - w[7]) * damped, 1.0, 10.0)
    }

    fun nextMemory(memory: Memory?, elapsedDays: Int, g: Int): Memory {
        if (memory == null) return Memory(initStability(g), clamp(initDifficulty(g), 1.0, 10.0))
        val s = memory.stability
        val d = memory.difficulty
        val stability: Double
        if (elapsedDays == 0) {
            val sinc = s.pow(-w[19]) * exp(w[17] * (g - 3 + w[18]))
            stability = s * (if (g >= 2) max(sinc, 1.0) else sinc)
        } else {
            val r = retrievability(elapsedDays.toDouble(), s)
            stability = if (g == 1) {
                val forget = w[11] * d.pow(-w[12]) * ((s + 1).pow(w[13]) - 1) * exp((1 - r) * w[14])
                min(forget, s / exp(w[17] * w[18]))
            } else {
                val hard = if (g == 2) w[15] else 1.0
                val easy = if (g == 4) w[16] else 1.0
                s * (1 + exp(w[8]) * (11 - d) * s.pow(-w[9]) * (exp((1 - r) * w[10]) - 1) * hard * easy)
            }
        }
        return Memory(clamp(stability, S_MIN, S_MAX), nextDifficulty(d, g))
    }

    fun memoryFromSm2(intervalDays: Double, ease: Double) = Memory(clamp(intervalDays, 0.1, S_MAX), clamp(11 - 4 * (ease - 1), 1.0, 10.0))

    // ── Datas (dias do calendário local) ────────────────────────────────────
    private fun zone(): ZoneId = ZoneId.systemDefault()
    fun startOfLocalDay(epochSec: Long): Long = Instant.ofEpochSecond(epochSec).atZone(zone()).toLocalDate().atStartOfDay(zone()).toEpochSecond()
    private fun dayAfter(epochSec: Long, days: Int): Long =
        Instant.ofEpochSecond(epochSec).atZone(zone()).toLocalDate().plusDays(days.toLong()).atStartOfDay(zone()).toEpochSecond()
    fun calendarDays(fromSec: Long, toSec: Long): Int =
        max(0L, ChronoUnit.DAYS.between(Instant.ofEpochSecond(fromSec).atZone(zone()).toLocalDate(), Instant.ofEpochSecond(toSec).atZone(zone()).toLocalDate())).toInt()

    private fun fuzz(days: Int, elapsed: Int, factor: Double, maxDays: Int): Int {
        if (days < 2.5) return days
        var delta = 1.0
        for ((start, end, f) in listOf(Triple(2.5, 7.0, 0.15), Triple(7.0, 20.0, 0.1), Triple(20.0, Double.POSITIVE_INFINITY, 0.05))) {
            delta += f * max(min(days.toDouble(), end) - start, 0.0)
        }
        var lo = max(2L, jsRound(days - delta)).toInt()
        val hi = min(jsRound(days + delta).toInt(), maxDays)
        if (days > elapsed) lo = max(lo, elapsed + 1)
        lo = min(lo, hi)
        return Math.floor(factor * (hi - lo + 1) + lo).toInt()
    }

    private fun stepDelayMin(steps: List<Double>, step: Int, rating: Int): Double {
        val current = steps.getOrNull(min(step, steps.size - 1)) ?: 1.0
        if (rating != 2) return current
        val next = steps.getOrNull(step + 1)
        return if (next != null) (current + next) / 2 else current * 1.5
    }

    private sealed interface Outcome {
        data class Minutes(val delayMin: Double, val state: CardState, val step: Int) : Outcome
        data class Days(val days: Double) : Outcome
    }

    /** Resultado das quatro respostas (1 Errei, 2 Difícil, 3 Bom, 4 Fácil). `random` em [0, 1) é o sorteio da variação. */
    fun scheduleAll(card: Scheduling, now: Long, options: DeckOptions = DeckOptions(), random: () -> Double = Math::random): Map<Int, Scheduling> {
        val o = options
        val factor = random()
        val ratings = listOf(1, 2, 3, 4)
        val memory: Memory? = when {
            card.state == CardState.NEW -> null
            card.stability != null && card.difficulty != null && card.stability != 0.0 && card.difficulty != 0.0 -> Memory(card.stability, card.difficulty)
            else -> memoryFromSm2(card.intervalDays.toDouble(), 2.5)
        }
        val elapsed = when {
            card.lastReviewAt != null -> calendarDays(card.lastReviewAt, now)
            card.state == CardState.REVIEW -> card.intervalDays
            else -> 0
        }
        val memories = ratings.associateWith { nextMemory(memory, elapsed, it) }
        fun days(g: Int): Outcome = Outcome.Days(intervalFor(memories.getValue(g).stability, o.desiredRetention))
        fun minutes(d: Double, s: CardState, st: Int): Outcome = Outcome.Minutes(d, s, st)

        val outcomes = HashMap<Int, Outcome>()
        if (card.state == CardState.REVIEW) {
            val steps = o.relearningStepsMin
            outcomes[1] = if (steps.isNotEmpty()) minutes(steps[0], CardState.RELEARNING, 0) else days(1)
            for (g in 2..4) outcomes[g] = days(g)
        } else {
            val relearning = card.state == CardState.RELEARNING
            val steps = if (relearning) o.relearningStepsMin else o.learningStepsMin
            val state = if (relearning) CardState.RELEARNING else CardState.LEARNING
            val step = if (card.state == CardState.NEW) 0 else min(card.step, max(0, steps.size - 1))
            outcomes[1] = if (steps.isNotEmpty()) minutes(steps[0], state, 0) else days(1)
            outcomes[2] = if (steps.isNotEmpty()) minutes(stepDelayMin(steps, step, 2), state, step) else days(2)
            outcomes[3] = if (step + 1 < steps.size) minutes(steps[step + 1], state, step + 1) else days(3)
            outcomes[4] = days(4)
        }

        val dv = HashMap<Int, Int>()
        for (g in ratings) (outcomes.getValue(g) as? Outcome.Days)?.let { dv[g] = clampI(jsRound(it.days).toInt(), 1, o.maxIntervalDays) }
        fun order() {
            val hard = dv[2]; val good = dv[3]; val easy = dv[4]
            if (hard != null && good != null) {
                dv[2] = min(hard, good)
                dv[3] = max(good, dv.getValue(2) + 1)
            }
            val before = dv[3] ?: dv[2]
            if (easy != null && before != null) dv[4] = max(easy, before + 1)
        }
        order()
        for (g in ratings) dv[g]?.let { dv[g] = fuzz(it, elapsed, factor, o.maxIntervalDays) }
        order()
        for (g in ratings) dv[g]?.let { dv[g] = clampI(it, 1, o.maxIntervalDays) }

        return ratings.associateWith { g ->
            val out = outcomes.getValue(g)
            val base = card.copy(
                reps = card.reps + 1,
                lapses = card.lapses + if (card.state == CardState.REVIEW && g == 1) 1 else 0,
                lastReviewAt = now,
                stability = memories.getValue(g).stability,
                difficulty = memories.getValue(g).difficulty,
            )
            when (out) {
                is Outcome.Days -> base.copy(state = CardState.REVIEW, step = 0, intervalDays = dv.getValue(g), due = dayAfter(now, dv.getValue(g)))
                is Outcome.Minutes -> {
                    val back = clampI(jsRound(intervalFor(memories.getValue(g).stability, o.desiredRetention)).toInt(), 1, o.maxIntervalDays)
                    base.copy(
                        state = out.state, step = out.step,
                        intervalDays = if (out.state == CardState.RELEARNING) back else 0,
                        due = now + (out.delayMin * MINUTE).roundToLong(),
                    )
                }
            }
        }
    }

    fun schedule(card: Scheduling, rating: Int, now: Long, options: DeckOptions = DeckOptions(), random: () -> Double = Math::random) =
        scheduleAll(card, now, options, random).getValue(rating)

    /** Segundos até a próxima revisão de cada botão, sem sorteio (como o desktop mostra nos botões). */
    fun previewIntervals(card: Scheduling, now: Long, options: DeckOptions = DeckOptions()): Map<Int, Long> =
        scheduleAll(card, now, options) { 0.5 }.mapValues { it.value.due - now }

    /** "<1 min", "6 min", "1 dia", "4 dias", "2,5 meses", "1,2 ano" (igual ao desktop). */
    fun formatInterval(seconds: Long, now: Long? = null): String {
        if (seconds < MINUTE) return "<1 min"
        if (seconds < 3600) return "${(seconds.toDouble() / MINUTE).roundToInt()} min"
        if (seconds < DAY * 0.75 && now == null) return "${(seconds / 3600.0).roundToInt()} h"
        val calendar = now?.let { ((startOfLocalDay(it + seconds) - startOfLocalDay(it)).toDouble() / DAY).roundToInt() }
        if (calendar == 0) return "${max(1, (seconds / 3600.0).roundToInt())} h"
        val days = calendar ?: (seconds.toDouble() / DAY).roundToInt()
        if (days < 30) return if (days == 1) "1 dia" else "$days dias"
        fun fmt(n: Double) = String.format(java.util.Locale("pt", "BR"), "%.1f", n).removeSuffix(",0")
        if (days < 365) { val m = days / 30.0; return "${fmt(m)} ${if (m < 1.95) "mês" else "meses"}" }
        val y = days / 365.0
        return "${fmt(y)} ${if (y < 1.95) "ano" else "anos"}"
    }

}
