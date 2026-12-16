package io.github.gabrielwaltrich.tramotak.updates

import io.github.gabrielwaltrich.tramotak.drive.Http
import io.github.gabrielwaltrich.tramotak.drive.UrlConnectionHttp
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class ReleaseInfo(val tag: String, val version: String, val url: String, val isNewer: Boolean)

/** Verificação de novas versões nas Releases do GitHub (M2/M6). */
object UpdateChecker {
    private val json = Json { ignoreUnknownKeys = true }
    const val RELEASES_API = "https://api.github.com/repos/gabrielwaltrich/Tramotak/releases/latest"

    suspend fun check(currentVersion: String, http: Http = UrlConnectionHttp): ReleaseInfo {
        val res = http.execute("GET", RELEASES_API, mapOf("Accept" to "application/vnd.github+json", "User-Agent" to "Tramotak-Android"), null)
        if (res.status !in 200..299) throw IllegalStateException("Não foi possível consultar Releases (${res.status}).")
        val o = json.parseToJsonElement(res.body.decodeToString()).jsonObject
        val tag = o["tag_name"]?.jsonPrimitive?.contentOrNull ?: ""
        val ver = tag.removePrefix("v")
        val url = o["html_url"]?.jsonPrimitive?.contentOrNull ?: "https://github.com/gabrielwaltrich/Tramotak/releases"
        return ReleaseInfo(tag, ver, url, isNewer(ver, currentVersion))
    }

    fun isNewer(candidate: String, current: String): Boolean {
        val a = candidate.split('.').map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        val b = current.split('.').map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(a.size, b.size)) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return av > bv
        }
        return false
    }
}
