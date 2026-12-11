package io.github.gabrielwaltrich.tramotak.scanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Issue 017: mesmos títulos e mesma ordem que o desktop (`cleanTitle` e `Intl.Collator`). */
@RunWith(RobolectricTestRunner::class)
class TitlesTest {
    @Test fun prefixoComPontoOuNbspSaiComoNoDesktop() {
        assertEquals("Intro", Titles.clean("1. Intro.mp4", Numbering.DOT))
        assertEquals("Introdução", Titles.clean("1. Introdução.mp4", Numbering.DOT))
        assertEquals("Final", Titles.clean("﻿3. Final.mp4", Numbering.DOT))
        assertEquals("Fim", Titles.clean("3 - Fim.mp4", Numbering.DASH))
    }

    @Test fun nomeSoNumeroContinuaLegivelEBordasSeguemONode() {
        assertEquals("01", Titles.clean("01.mp4", Numbering.DOT))
        assertEquals("a.", Titles.clean("a..mp4", Numbering.NONE)) // extname("a..mp4") = ".mp4"
        assertEquals("x", Titles.clean(" x .mp4", Numbering.NONE))
    }

    @Test fun trimComoOJavaScript() {
        assertEquals("a", JsText.trim(" ﻿ a 　"))
    }

    @Test fun ordemNaturalIgnoraCaixaAcentoEZeros() {
        val sorted = listOf("aula 10", "aula 9", "Aula 09", "ágora", "Zebra", "b").sortedWith(NaturalSort)
        assertEquals(listOf("ágora", "aula 9", "Aula 09", "aula 10", "b", "Zebra"), sorted)
        assertTrue(NaturalSort.compare("2 a", "10 a") < 0)
        assertEquals(0, NaturalSort.compare("e", "É"))
    }
}
