package io.github.gabrielwaltrich.tramotak.srs

import java.util.TimeZone
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/** As agendas do Android têm de bater com as do desktop (tests/srs-vectors/fsrs.json, gerado por src/shared/srs.ts). */
class SrsVectorsTest {
    private lateinit var tz: TimeZone
    @Before fun utc() { tz = TimeZone.getDefault(); TimeZone.setDefault(TimeZone.getTimeZone("UTC")) }
    @After fun restore() { TimeZone.setDefault(tz) }

    @Test fun `sequencia de respostas igual ao desktop`() {
        val text = javaClass.classLoader!!.getResource("fsrs.json")!!.readText()
        val root = Json.parseToJsonElement(text).jsonObject
        var card = Scheduling()
        for (s in root["steps"]!!.jsonArray.map { it.jsonObject }) {
            val now = s["now"]!!.jsonPrimitive.long
            card = Fsrs.schedule(card, s["rating"]!!.jsonPrimitive.int, now) { 0.5 }
            assertEquals(s["state"]!!.jsonPrimitive.content, card.state.wire)
            assertEquals(s["step"]!!.jsonPrimitive.int, card.step)
            assertEquals(s["interval"]!!.jsonPrimitive.int, card.intervalDays)
            assertEquals(s["due"]!!.jsonPrimitive.long, card.due)
            assertEquals(s["lapses"]!!.jsonPrimitive.int, card.lapses)
            assertEquals(s["stability"]!!.jsonPrimitive.double, card.stability!!, 1e-9)
            assertEquals(s["difficulty"]!!.jsonPrimitive.double, card.difficulty!!, 1e-9)
        }
    }

    @Test fun `rotulos de intervalo`() {
        assertEquals("<1 min", Fsrs.formatInterval(30))
        assertEquals("10 min", Fsrs.formatInterval(600))
        assertEquals("1 dia", Fsrs.formatInterval(86_400 * 1, 0))
        assertEquals("4 dias", Fsrs.formatInterval(86_400 * 4, 0))
    }
}
