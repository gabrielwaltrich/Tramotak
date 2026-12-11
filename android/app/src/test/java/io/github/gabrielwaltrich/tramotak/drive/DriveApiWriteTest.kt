package io.github.gabrielwaltrich.tramotak.drive

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Issue 018: escrita do Drive (`ensureFolder`/`upload`) com um HTTP falso que registra as chamadas. */
class DriveApiWriteTest {
    private class Call(val method: String, val url: String, val body: String)

    private fun api(calls: MutableList<Call>, respond: (Call) -> HttpResult) = DriveApi({ "t" }, Http { m, u, _, b -> Call(m, u, b?.decodeToString().orEmpty()).also { calls += it }.let(respond) })
    private fun ok(json: String) = HttpResult(200, json.toByteArray())

    @Test fun reaproveitaAPastaSalvaSeNaoEstaNaLixeira() = runTest {
        val calls = mutableListOf<Call>()
        val id = api(calls) { ok("""{"id":"salva","trashed":false}""") }.ensureFolder("Tramotak Sync", "salva")
        assertEquals("salva", id)
        assertEquals(1, calls.size)
    }

    @Test fun pastaSalvaNaLixeiraProcuraPeloNomeECriaSoSeNaoExistir() = runTest {
        val calls = mutableListOf<Call>()
        val api = api(calls) { c ->
            when {
                c.url.contains("/files/salva") -> ok("""{"id":"salva","trashed":true}""")
                c.method == "GET" -> ok("""{"files":[]}""")
                else -> ok("""{"id":"nova"}""")
            }
        }
        assertEquals("nova", api.ensureFolder("Tramotak Sync", "salva"))
        val create = calls.last()
        assertEquals("POST", create.method)
        assertTrue(create.body.contains("\"name\":\"Tramotak Sync\""))
        assertTrue(create.body.contains("application/vnd.google-apps.folder"))
    }

    @Test fun achaAPastaExistenteNaRaizSemCriarOutra() = runTest {
        val calls = mutableListOf<Call>()
        val api = api(calls) { ok("""{"files":[{"id":"ja-existe","name":"Tramotak Sync","mimeType":"application/vnd.google-apps.folder"}]}""") }
        assertEquals("ja-existe", api.ensureFolder("Tramotak Sync", null))
        assertTrue(calls.none { it.method == "POST" })
    }

    @Test fun uploadMandaNomeEPastaPaiNoMultipartEDevolveOId() = runTest {
        val calls = mutableListOf<Call>()
        val id = api(calls) { ok("""{"id":"arq1"}""") }.upload("log-1.jsonl", "pasta9", "linha\n".toByteArray())
        assertEquals("arq1", id)
        val c = calls.single()
        assertTrue(c.url.contains("uploadType=multipart"))
        assertTrue(c.body.contains("\"parents\":[\"pasta9\"]"))
        assertTrue(c.body.contains("\"name\":\"log-1.jsonl\""))
        assertTrue(c.body.contains("linha\n"))
    }

    @Test fun uploadComErroDoDriveLancaExcecaoEmVezDeDevolverIdInventado() = runTest {
        val api = api(mutableListOf()) { HttpResult(403, """{"error":{"message":"quota"}}""".toByteArray()) }
        val e = runCatching { api.upload("x", "p", ByteArray(0)) }.exceptionOrNull()
        assertTrue(e is DriveException)
    }
}
