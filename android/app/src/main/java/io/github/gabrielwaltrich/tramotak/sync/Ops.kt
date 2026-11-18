package io.github.gabrielwaltrich.tramotak.sync

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/** Uma operação do log de sincronização (docs/SYNC.md §4). `d` é a linha inteira (put) ou nula (del). */
data class RemoteOp(val e: String, val k: String, val op: String, val hlc: String, val d: JsonObject?) {
    val isDelete: Boolean get() = op == "del"
}

object OpsJson {
    private val json = Json { ignoreUnknownKeys = true }

    /** Lê um arquivo de log (uma operação por linha). Linhas estragadas são ignoradas; as outras valem. */
    fun parseLog(text: String): List<RemoteOp> =
        text.lineSequence().mapNotNull { line -> if (line.isBlank()) null else parseOp(line) }.toList()

    fun parseOp(line: String): RemoteOp? = runCatching {
        val o = json.parseToJsonElement(line).jsonObject
        val op = o["op"]?.jsonPrimitive?.contentOrNull
        if (op != "put" && op != "del") return null
        val d = o["d"]
        RemoteOp(
            e = o["e"]?.jsonPrimitive?.contentOrNull ?: return null,
            k = o["k"]?.jsonPrimitive?.contentOrNull ?: return null,
            op = op,
            hlc = o["hlc"]?.jsonPrimitive?.contentOrNull ?: return null,
            d = if (d == null || d is JsonNull) null else d.jsonObject,
        )
    }.getOrNull()

    fun toLine(op: RemoteOp, device: String): String {
        val fields = linkedMapOf<String, JsonElement>(
            "hlc" to JsonPrimitive(op.hlc),
            "dev" to JsonPrimitive(device),
            "e" to JsonPrimitive(op.e),
            "k" to JsonPrimitive(op.k),
            "op" to JsonPrimitive(op.op),
            "d" to (op.d ?: JsonNull),
        )
        return JsonObject(fields).toString()
    }
}

// Leitura tolerante dos campos de uma linha (o outro lado pode mandar null).
fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.let { it.longOrNull ?: it.doubleOrNull?.toLong() }
fun JsonObject.double(key: String): Double? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.doubleOrNull
fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject
