package io.github.gabrielwaltrich.tramotak.drive

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

const val FOLDER_MIME = "application/vnd.google-apps.folder"
private const val SHORTCUT_MIME = "application/vnd.google-apps.shortcut"
private const val GOOGLE_APPS = "application/vnd.google-apps."
private const val API = "https://www.googleapis.com/drive/v3"
private const val UPLOAD = "https://www.googleapis.com/upload/drive/v3"
private const val FIELDS = "id,name,mimeType,size,modifiedTime,md5Checksum,shortcutDetails(targetId,targetMimeType)"

data class DriveFile(val id: String, val name: String, val mimeType: String, val size: Long, val version: String, val modifiedMs: Long, val ownedByMe: Boolean = true) {
    val isFolder: Boolean get() = mimeType == FOLDER_MIME
}

class DriveException(message: String, val status: Int = 0) : Exception(message)

/** Quem fornece o token de acesso (AppAuth no app; falso nos testes). */
fun interface TokenProvider {
    suspend fun token(forceRefresh: Boolean): String
}

class HttpResult(val status: Int, val body: ByteArray, val headers: Map<String, String> = emptyMap())

/** Camada HTTP trocável (nos testes devolve respostas prontas). */
fun interface Http {
    suspend fun execute(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpResult
}

object UrlConnectionHttp : Http {
    override suspend fun execute(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpResult =
        withContext(Dispatchers.IO) {
            val c = URL(url).openConnection() as HttpURLConnection
            try {
                c.requestMethod = method
                c.connectTimeout = 20_000
                c.readTimeout = 60_000
                headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
                if (body != null) {
                    c.doOutput = true
                    c.outputStream.use { it.write(body) }
                }
                val status = c.responseCode
                val stream = if (status in 200..299) c.inputStream else c.errorStream
                HttpResult(status, stream?.use { it.readBytes() } ?: ByteArray(0))
            } finally {
                c.disconnect()
            }
        }
}

/** O que o resto do app precisa do Drive para ler cursos (permite um Drive de mentira nos testes). */
interface DriveSource {
    suspend fun children(folderId: String): List<DriveFile>
}

/** Cliente mínimo da API do Drive v3 (listar, ler texto, criar arquivos). O vídeo não passa por aqui: o ExoPlayer lê direto. */
class DriveApi(private val tokens: TokenProvider, private val http: Http = UrlConnectionHttp) : DriveSource {
    private val json = Json { ignoreUnknownKeys = true }

    private suspend fun send(method: String, url: String, headers: Map<String, String> = emptyMap(), body: ByteArray? = null): HttpResult {
        suspend fun once(force: Boolean) = http.execute(method, url, headers + ("Authorization" to "Bearer ${tokens.token(force)}"), body)
        var r = once(false)
        if (r.status == 401) r = once(true)
        if (r.status !in 200..299) throw DriveException(errorMessage(r), r.status)
        return r
    }

    private fun errorMessage(r: HttpResult): String {
        val reason = runCatching {
            json.parseToJsonElement(r.body.decodeToString()).jsonObject["error"]!!.jsonObject["errors"]!!.jsonArray[0].jsonObject["reason"]!!.jsonPrimitive.content
        }.getOrDefault("")
        return when {
            r.status == 401 -> "A conexão com o Google expirou. Entre de novo."
            r.status == 404 -> "Arquivo ou pasta não encontrado no Drive (apagado ou sem acesso)."
            reason == "downloadQuotaExceeded" -> "O Google bloqueou temporariamente o download deste arquivo (cota excedida). Tente mais tarde."
            r.status == 403 && reason.contains("ateLimit") -> "O Google pediu para esperar um pouco. Tente de novo em instantes."
            r.status == 403 && reason == "storageQuotaExceeded" -> "O seu Drive está sem espaço livre."
            r.status == 403 -> "Sem permissão no Drive para esta operação."
            else -> "O Drive respondeu ${r.status}"
        }
    }

    private fun quote(v: String) = "'" + v.replace("\\", "\\\\").replace("'", "\\'") + "'"
    private fun enc(v: String) = URLEncoder.encode(v, "UTF-8")

    private suspend fun list(query: String, fields: String = FIELDS): List<DriveFile> {
        val out = mutableListOf<DriveFile>()
        var page: String? = null
        do {
            val url = buildString {
                append("$API/files?q=${enc(query)}&fields=${enc("nextPageToken,files($fields)")}&pageSize=1000&orderBy=name")
                append("&supportsAllDrives=true&includeItemsFromAllDrives=true")
                if (page != null) append("&pageToken=${enc(page!!)}")
            }
            val data = json.parseToJsonElement(send("GET", url).body.decodeToString()).jsonObject
            out += parseFiles(data["files"] as? JsonArray ?: JsonArray(emptyList()))
            page = data["nextPageToken"]?.jsonPrimitive?.content
        } while (page != null)
        return out
    }

    override suspend fun children(folderId: String): List<DriveFile> = list("${quote(folderId)} in parents and trashed = false")

    suspend fun folders(parent: String?, shared: Boolean): List<DriveFile> {
        val q = when {
            parent != null -> "${quote(parent)} in parents and mimeType = '$FOLDER_MIME' and trashed = false"
            shared -> "sharedWithMe = true and mimeType = '$FOLDER_MIME' and trashed = false"
            else -> "'root' in parents and mimeType = '$FOLDER_MIME' and trashed = false"
        }
        return list(q, "id,name,mimeType")
    }

    suspend fun folderName(id: String): String {
        val o = json.parseToJsonElement(send("GET", "$API/files/${enc(id)}?fields=id,name,mimeType&supportsAllDrives=true").body.decodeToString()).jsonObject
        if (o["mimeType"]?.jsonPrimitive?.content != FOLDER_MIME) throw DriveException("Isto não é uma pasta do Drive.")
        return o["name"]!!.jsonPrimitive.content
    }

    suspend fun readText(fileId: String): String =
        send("GET", "$API/files/${enc(fileId)}?alt=media&supportsAllDrives=true").body.decodeToString()

    suspend fun downloadBytes(fileId: String): ByteArray =
        send("GET", "$API/files/${enc(fileId)}?alt=media&supportsAllDrives=true").body

    suspend fun deleteFile(fileId: String) {
        send("DELETE", "$API/files/${enc(fileId)}?supportsAllDrives=true")
    }

    suspend fun trashFile(fileId: String) {
        send("PATCH", "$API/files/${enc(fileId)}?supportsAllDrives=true", mapOf("Content-Type" to "application/json"), """{"trashed":true}""".toByteArray())
    }

    suspend fun foldersNamed(prefix: String): List<DriveFile> =
        list("name contains ${quote(prefix)} and mimeType = '$FOLDER_MIME' and trashed = false", "id,name,mimeType,ownedByMe").filter { it.name.startsWith(prefix) }

    suspend fun files(folderId: String): List<DriveFile> = children(folderId).filter { !it.isFolder }

    /** Pasta do próprio app na raiz do Drive (escopo `drive.file`); reaproveita `savedId` se ainda existir. */
    suspend fun ensureFolder(name: String, savedId: String?): String {
        if (savedId != null) {
            val ok = runCatching { json.parseToJsonElement(send("GET", "$API/files/${enc(savedId)}?fields=id,trashed").body.decodeToString()).jsonObject["trashed"]?.jsonPrimitive?.content != "true" }
            if (ok.getOrDefault(false)) return savedId
        }
        list("name = ${quote(name)} and mimeType = '$FOLDER_MIME' and trashed = false and 'root' in parents", "id,name,mimeType").firstOrNull()?.let { return it.id }
        val body = """{"name":${JsonPrimitiveString(name)},"mimeType":"$FOLDER_MIME"}""".toByteArray()
        val created = send("POST", "$API/files?fields=id", mapOf("Content-Type" to "application/json"), body).body.decodeToString()
        return json.parseToJsonElement(created).jsonObject["id"]!!.jsonPrimitive.content
    }

    suspend fun upload(name: String, parentId: String, data: ByteArray): String {
        val boundary = "tramotak${System.currentTimeMillis().toString(36)}"
        val head = "--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
            """{"name":${JsonPrimitiveString(name)},"parents":["$parentId"]}""" +
            "\r\n--$boundary\r\nContent-Type: application/octet-stream\r\n\r\n"
        val body = head.toByteArray() + data + "\r\n--$boundary--".toByteArray()
        val r = send("POST", "$UPLOAD/files?uploadType=multipart&fields=id", mapOf("Content-Type" to "multipart/related; boundary=$boundary"), body)
        return json.parseToJsonElement(r.body.decodeToString()).jsonObject["id"]!!.jsonPrimitive.content
    }

    companion object {
        /** Lê a lista de arquivos; atalhos viram o alvo (com o nome do atalho); documentos do Google ficam de fora. */
        fun parseFiles(array: JsonArray): List<DriveFile> = array.mapNotNull { el ->
            val o = el.jsonObject
            val mime = o["mimeType"]?.jsonPrimitive?.content ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.content ?: return@mapNotNull null
            val shortcut = o["shortcutDetails"] as? JsonObject
            val (id, realMime) = if (mime == SHORTCUT_MIME && shortcut != null) {
                shortcut["targetId"]!!.jsonPrimitive.content to shortcut["targetMimeType"]!!.jsonPrimitive.content
            } else {
                (o["id"]?.jsonPrimitive?.content ?: return@mapNotNull null) to mime
            }
            if (realMime.startsWith(GOOGLE_APPS) && realMime != FOLDER_MIME) return@mapNotNull null
            val modified = o["modifiedTime"]?.jsonPrimitive?.content
            DriveFile(
                id = id,
                name = name,
                mimeType = realMime,
                size = o["size"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0,
                version = o["md5Checksum"]?.jsonPrimitive?.content ?: modified.orEmpty(),
                modifiedMs = modified?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0,
                ownedByMe = o["ownedByMe"]?.jsonPrimitive?.content != "false",
            )
        }
    }
}

/** Texto JSON seguro (aspas, barras e acentos escapados) para montar o corpo das requisições. */
@Suppress("FunctionName")
private fun JsonPrimitiveString(value: String): String = kotlinx.serialization.json.JsonPrimitive(value).toString()
