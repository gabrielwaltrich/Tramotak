package io.github.gabrielwaltrich.tramotak.scanner

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Roda os vetores do scanner do desktop (tests/scan-vectors): o celular tem de montar as mesmas aulas. */
@RunWith(RobolectricTestRunner::class)
class ScanVectorsTest {
    private fun node(json: JsonObject, name: String, rel: String): DirNode {
        fun join(n: String) = if (rel.isEmpty()) n else "$rel/$n"
        val dir = DirNode(name, rel)
        for (f in json["f"]?.jsonArray.orEmpty()) {
            val n = f.jsonPrimitive.content
            val cls = Files.classify(n)
            if (cls != FileClass.IGNORED) dir.files += FileEntry(n, join(n), cls)
        }
        for ((n, child) in json["d"]?.jsonObject.orEmpty()) dir.dirs += node(child.jsonObject, n, join(n))
        return dir
    }

    private fun lessonJson(l: ScannedLesson): JsonElement = JsonObject(
        mapOf(
            "rel" to JsonPrimitive(l.relPath),
            "title" to JsonPrimitive(l.title),
            "kind" to JsonPrimitive(l.kind.name.lowercase()),
            "assets" to JsonArray(
                l.assets.map {
                    JsonObject(
                        mapOf(
                            "kind" to JsonPrimitive(it.kind.name.lowercase()),
                            "rel" to JsonPrimitive(it.relPath),
                            "lang" to (it.lang?.let(::JsonPrimitive) ?: JsonNull),
                        ),
                    )
                },
            ),
        ),
    )

    private fun moduleJson(m: ScannedModule): JsonElement = JsonObject(
        mapOf(
            "title" to JsonPrimitive(m.title),
            "rel" to JsonPrimitive(m.relPath),
            "lessons" to JsonArray(m.lessons.map(::lessonJson)),
            "children" to JsonArray(m.children.map(::moduleJson)),
        ),
    )

    @Test
    fun vetoresDoScannerCompartilhadosComODesktop() {
        val text = javaClass.classLoader!!.getResourceAsStream("courses.json")!!.bufferedReader().readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        for (case in cases.map { it.jsonObject }) {
            val name = case["name"]!!.jsonPrimitive.content
            val options = case["options"]!!.jsonObject
            val structure = Structure.valueOf(options["structure"]!!.jsonPrimitive.content.uppercase())
            val numbering = Numbering.valueOf(options["numbering"]!!.jsonPrimitive.content.uppercase())
            val tree = node(case["in"]!!.jsonObject, "", "")
            CourseScanner.sortTree(tree)
            val scan = CourseScanner.scan(tree, structure, numbering)
            val actual = JsonObject(
                mapOf(
                    "structure" to JsonPrimitive(scan.structure.name.lowercase()),
                    "lessons" to JsonArray(scan.lessons.map(::lessonJson)),
                    "modules" to JsonArray(scan.modules.map(::moduleJson)),
                ),
            )
            assertEquals(name, case["out"]!!.jsonObject, actual)
        }
    }
}
