package io.github.gabrielwaltrich.tramotak.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Espelha tests/unit/hlc.test.ts do desktop: os dois lados têm de carimbar e ordenar igual. */
class HlcTest {
    @Test
    fun formataELeDeVolta() {
        val text = HlcText.format(Hlc(1763500000000, 3, "a1b2"))
        assertEquals("1763500000000-0003-a1b2", text)
        assertEquals(Hlc(1763500000000, 3, "a1b2"), HlcText.parse(text))
        assertNull(HlcText.parse("lixo"))
        assertTrue(HlcText.compare("1763500000000-0003-a1b2", "1763500000000-0010-a1b2") < 0)
        assertTrue(HlcText.compare("1763500000001-0000-0000", "1763500000000-ffff-ffff") > 0)
    }

    @Test
    fun idDoDispositivoViraQuatroHexadecimais() {
        assertEquals("a1b2", HlcText.nodeOf("A1B2C3D4-0000"))
        assertEquals("0000", HlcText.nodeOf("zz"))
    }

    @Test
    fun cadaCarimboEMaiorQueOAnterior() {
        var wall = 1000L
        val clock = HlcClock("aaaa", null) { wall }
        val a = clock.tick()
        val b = clock.tick()
        wall = 500 // o relógio voltou
        val c = clock.tick()
        assertTrue(HlcText.compare(a, b) < 0)
        assertTrue(HlcText.compare(b, c) < 0)
    }

    @Test
    fun oQueVemDepoisDeVerOutroOrdenaDepoisMesmoComHoraErrada() {
        val fast = HlcClock("aaaa", null) { 1_000_000_000_000 + 3 * 3_600_000 } // adiantado algumas horas
        val slow = HlcClock("bbbb", null) { 1_000_000_000_000 }
        val fromFast = fast.tick()
        slow.observe(fromFast)
        assertTrue(HlcText.compare(fromFast, slow.tick()) < 0)
    }

    @Test
    fun contadorEsgotadoAvancaUmMilissegundo() {
        val clock = HlcClock("aaaa", HlcText.format(Hlc(7000, 0xffff, "aaaa"))) { 7000 }
        assertEquals("0000000007001-0000-aaaa", clock.tick())
    }

    @Test
    fun carimboNoFuturoNaoAdiantaORelogio() {
        val clock = HlcClock("aaaa", null) { 1_763_500_000_000 }
        clock.tick()
        val before = clock.current()
        clock.observe("9999999999999-0000-bbbb")
        clock.observe("1795036000000-0000-bbbb") // 1 ano à frente
        assertEquals(before, clock.current())
        assertTrue(!HlcText.isPlausible("9999999999999-0000-bbbb", 1_763_500_000_000))
        assertTrue(!HlcText.isPlausible("lixo", 1_763_500_000_000))
        clock.observe(HlcText.format(Hlc(1_763_500_000_000 + 3_600_000, 0, "bbbb"))) // 1 h à frente vale
        assertTrue(clock.current() > before)
    }

    @Test
    fun relogioJaEnvenenadoNoDiscoEDescartado() {
        val clock = HlcClock("aaaa", "9999999999999-0002-aaaa") { 1_763_500_000_000 }
        assertTrue(clock.tick().startsWith("1763500000000"))
    }
}
