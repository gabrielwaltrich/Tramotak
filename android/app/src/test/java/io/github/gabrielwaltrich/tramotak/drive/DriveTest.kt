package io.github.gabrielwaltrich.tramotak.drive

import io.github.gabrielwaltrich.tramotak.scanner.CourseScanner
import io.github.gabrielwaltrich.tramotak.scanner.Numbering
import io.github.gabrielwaltrich.tramotak.scanner.Structure
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DriveTest {
    private fun file(id: String, name: String, size: Long = 100, mime: String = "video/mp4") = DriveFile(id, name, mime, size, "v-$id", 1000)
    private fun folder(id: String, name: String) = DriveFile(id, name, FOLDER_MIME, 0, "", 0)

    private class FakeDrive(val tree: Map<String, List<DriveFile>>) : DriveSource {
        override suspend fun children(folderId: String) = tree[folderId].orEmpty()
    }

    @Test
    fun leArvoreDoDriveEMontaOCursoComOsMesmosCaminhosDoDesktop() = runTest {
        val drive = FakeDrive(
            mapOf(
                "root" to listOf(folder("m1", "1. Introdução"), folder("m2", "2. Avançado"), file("x", "notas.tmp")),
                "m1" to listOf(file("a", "1. Boas-vindas.mp4"), file("s", "1. Boas-vindas.pt-BR.srt", 10), file("b", "2. Conceitos.mp4"), file("dup", "2. Conceitos.mp4")),
                "m2" to listOf(file("c", "1. Prática.mp4"), file("p", "1. Prática.pdf", 50)),
            ),
        )
        val tree = readDriveTree(drive, "root")
        val scan = CourseScanner.scan(tree.tree, Structure.AUTO, Numbering.DOT)
        assertEquals(listOf("Introdução", "Avançado"), scan.modules.map { it.title })
        assertEquals(listOf("1. Introdução/1. Boas-vindas.mp4", "1. Introdução/2. Conceitos.mp4"), scan.modules[0].lessons.map { it.relPath })
        assertEquals("a", tree.remote["1. Introdução/1. Boas-vindas.mp4"]?.fileId)
        assertEquals("b", tree.remote["1. Introdução/2. Conceitos.mp4"]?.fileId) // nome repetido: fica o primeiro
        assertNull(tree.remote["notas.tmp"])
    }

    @Test
    fun falhaAoListarUmaSubpastaAbortaALeituraEmVezDeDevolverUmaArvoreParcial() = runTest {
        val drive = object : DriveSource {
            override suspend fun children(folderId: String): List<DriveFile> = when (folderId) {
                "root" -> listOf(folder("m1", "1. Intro"), folder("m2", "2. Proibida"))
                "m1" -> listOf(file("a", "a.mp4"))
                else -> throw IllegalStateException("403")
            }
        }
        val e = runCatching { readDriveTree(drive, "root") }.exceptionOrNull()
        assertNotNull("uma árvore parcial faria o app achar que as aulas sumiram", e)
    }

    @Test
    fun interpretaAListaDoDriveSeguindoAtalhosEIgnorandoDocumentosDoGoogle() {
        val body = """{"files":[
          {"id":"1","name":"aula.mp4","mimeType":"video/mp4","size":"1234","modifiedTime":"2025-01-02T03:04:05.000Z","md5Checksum":"abc"},
          {"id":"2","name":"Planilha","mimeType":"application/vnd.google-apps.spreadsheet"},
          {"id":"3","name":"Atalho p/ pasta","mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"99","targetMimeType":"application/vnd.google-apps.folder"}}
        ]}"""
        val files = DriveApi.parseFiles(Json.parseToJsonElement(body).jsonObject["files"]!!.jsonArray)
        assertEquals(listOf("aula.mp4", "Atalho p/ pasta"), files.map { it.name })
        assertEquals(1234L, files[0].size)
        assertEquals("abc", files[0].version)
        assertTrue(files[1].isFolder)
        assertEquals("99", files[1].id)
    }

    @Test
    fun renovaOTokenUmaVezQuandoOGoogleDiz401() = runTest {
        val calls = mutableListOf<String>()
        var forced = 0
        val api = DriveApi(
            tokens = { force -> if (force) forced++.let { "novo" } else "velho" },
            http = Http { _, _, headers, _ ->
                calls += headers["Authorization"]!!
                if (headers["Authorization"] == "Bearer velho") HttpResult(401, ByteArray(0)) else HttpResult(200, """{"files":[]}""".toByteArray())
            },
        )
        assertEquals(emptyList<DriveFile>(), api.children("pasta"))
        assertEquals(listOf("Bearer velho", "Bearer novo"), calls)
        assertEquals(1, forced)
    }

    @Test
    fun errosDoDriveViramMensagemEmPortugues() = runTest {
        val api = DriveApi({ "t" }, Http { _, _, _, _ -> HttpResult(404, "{}".toByteArray()) })
        val e = runCatching { api.children("x") }.exceptionOrNull()
        assertNotNull(e)
        assertTrue(e!!.message!!.contains("não encontrado"))
    }
}
