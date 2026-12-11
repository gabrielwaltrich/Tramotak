package io.github.gabrielwaltrich.tramotak.sync

import java.util.Locale

/**
 * Relógio lógico híbrido (docs/SYNC.md §3). Porta exata de `src/shared/hlc.ts`: o texto
 * `<ms, 13 dígitos>-<contador, 4 hex>-<dispositivo, 4 hex>` ordena como o tempo.
 */
data class Hlc(val ms: Long, val counter: Int, val node: String)

/** Quanto um carimbo recebido pode estar à frente do relógio local (docs/SYNC.md §3). Passou disso, é recusado. */
const val HLC_MAX_DRIFT_MS = 24L * 60 * 60 * 1000

object HlcText {
    private val PATTERN = Regex("^(\\d{13})-([0-9a-f]{4})-([0-9a-f]{4})$")

    fun format(h: Hlc): String = String.format(Locale.ROOT, "%013d-%04x-%s", h.ms, h.counter, h.node)

    fun parse(text: String): Hlc? {
        val m = PATTERN.matchEntire(text) ?: return null
        return Hlc(m.groupValues[1].toLong(), m.groupValues[2].toInt(16), m.groupValues[3])
    }

    /** Os 4 primeiros caracteres hexadecimais do id do dispositivo. */
    fun nodeOf(deviceId: String): String =
        deviceId.filter { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }.take(4).lowercase(Locale.ROOT).padEnd(4, '0')

    fun compare(a: String, b: String): Int = a.compareTo(b).coerceIn(-1, 1)

    /** O carimbo é bem formado e não está mais de [HLC_MAX_DRIFT_MS] à frente de `now`. */
    fun isPlausible(text: String, now: Long): Boolean {
        val h = parse(text) ?: return false
        return h.ms <= now + HLC_MAX_DRIFT_MS
    }
}

class HlcClock(
    private val node: String,
    initial: String? = null,
    private val now: () -> Long = System::currentTimeMillis,
) {
    // Um relógio já "envenenado" guardado no disco é descartado: o do aparelho volta a valer.
    private var last: Hlc = initial?.let(HlcText::parse)?.takeIf { it.ms <= now() + HLC_MAX_DRIFT_MS } ?: Hlc(0, 0, node)

    fun current(): String = HlcText.format(last)

    /** Novo carimbo para uma mudança local. */
    fun tick(): String {
        val wall = now()
        last = if (wall > last.ms) Hlc(wall, 0, node) else bump(last)
        return HlcText.format(last)
    }

    /** Adianta o relógio ao receber o carimbo de outro dispositivo. */
    fun observe(remote: String) {
        val r = HlcText.parse(remote) ?: return
        if (r.ms > now() + HLC_MAX_DRIFT_MS) return // carimbo no futuro: não adianta o relógio
        val top = maxOf(now(), last.ms, r.ms)
        last = when {
            top == last.ms && top == r.ms -> Hlc(top, minOf(maxOf(last.counter, r.counter) + 1, MAX_COUNTER), node)
            top == last.ms -> bump(last)
            top == r.ms -> Hlc(top, minOf(r.counter + 1, MAX_COUNTER), node)
            else -> Hlc(top, 0, node)
        }
    }

    private fun bump(h: Hlc): Hlc =
        if (h.counter >= MAX_COUNTER) Hlc(h.ms + 1, 0, node) else Hlc(h.ms, h.counter + 1, node)

    private companion object {
        const val MAX_COUNTER = 0xffff
    }
}
