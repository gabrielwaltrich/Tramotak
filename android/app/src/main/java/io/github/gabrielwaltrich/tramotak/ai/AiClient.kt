package io.github.gabrielwaltrich.tramotak.ai

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import io.github.gabrielwaltrich.tramotak.auth.KeystoreCipher
import io.github.gabrielwaltrich.tramotak.auth.SecretCipher
import io.github.gabrielwaltrich.tramotak.drive.Http
import io.github.gabrielwaltrich.tramotak.drive.UrlConnectionHttp
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Cliente de IA e transcrição na nuvem (P10).
 * Regras de privacidade do projeto (CLAUDE.md e docs/ROADMAP-ANDROID.md):
 * - Chaves de API ficam cifradas SOMENTE no Android Keystore e NUNCA sincronizam.
 * - A IA recebe APENAS o conteúdo estudado (fala/transcrição/texto), NUNCA título do curso, nome da aula ou arquivos.
 */
@Serializable
data class AiConfig(
    val provider: String = "gemini", // gemini, openrouter, anthropic, openai, ollama
    val model: String = "gemini-2.5-flash",
    val baseUrl: String = "",
    val sttEndpoint: String = "https://api.groq.com/openai/v1/audio/transcriptions",
    val sttModel: String = "whisper-large-v3-turbo",
)

data class AiProviderMeta(val id: String, val label: String, val defaultModel: String, val needsKey: Boolean, val hint: String)

val AI_PROVIDERS = listOf(
    AiProviderMeta("gemini", "Gemini (Google)", "gemini-2.5-flash", true, "Grátis com chave do Google AI Studio (AIza…)"),
    AiProviderMeta("openrouter", "OpenRouter", "openrouter/free", true, "Modelos gratuitos e pagos (sk-or-…)"),
    AiProviderMeta("anthropic", "Claude (Anthropic)", "claude-sonnet-4-5", true, "Chave do Claude Console (sk-ant-…)"),
    AiProviderMeta("openai", "Compatível com OpenAI", "gpt-4.1-mini", true, "OpenAI, Groq, LM Studio, vLLM"),
    AiProviderMeta("ollama", "Ollama (local)", "llama3.2:3b", false, "Servidor Ollama na rede local (http://IP:11434)"),
)

/** Armazena chaves de IA/STT cifradas no Keystore (separado do Room: nunca entra em backup nem em sync). */
class AiKeyStore(private val prefs: SharedPreferences, private val cipher: SecretCipher) {
    fun save(provider: String, key: String) {
        val trimmed = key.trim()
        if (trimmed.isEmpty()) { prefs.edit().remove("key_$provider").apply(); return }
        val sealed = Base64.encodeToString(cipher.encrypt(trimmed.toByteArray()), Base64.NO_WRAP)
        prefs.edit().putString("key_$provider", sealed).apply()
    }

    fun load(provider: String): String? {
        val raw = prefs.getString("key_$provider", null) ?: return null
        return runCatching { cipher.decrypt(Base64.decode(raw, Base64.NO_WRAP)).decodeToString() }.getOrNull()
    }

    fun hasKey(provider: String): Boolean = !load(provider).isNullOrBlank()
    fun clearAll() = prefs.edit().clear().apply()

    companion object {
        fun create(ctx: Context) = AiKeyStore(ctx.getSharedPreferences("tramotak_ai_keys", Context.MODE_PRIVATE), KeystoreCipher.create())
    }
}

data class GeneratedCard(val front: String, val back: String)
data class GeneratedQuiz(val statement: String, val options: List<String>, val correctIndex: Int, val explanation: String)

class AiClient(private val keys: AiKeyStore, private val http: Http = UrlConnectionHttp) {
    private val json = Json { ignoreUnknownKeys = true }

    companion object {
        /** Regras de conteúdo idênticas a `CONTENT_RULES` do desktop (`src/shared/ai.ts`). */
        const val CONTENT_RULES =
            "Responda sempre em português do Brasil. Baseie-se estritamente no assunto tratado no material fornecido. " +
                "Nunca pergunte nem comente sobre o vídeo, a aula, o professor ou o material em si — foque apenas no conteúdo técnico/conceitual."
    }

    suspend fun complete(config: AiConfig, system: String, prompt: String): String {
        val key = keys.load(config.provider).orEmpty()
        val meta = AI_PROVIDERS.firstOrNull { it.id == config.provider } ?: AI_PROVIDERS[0]
        if (meta.needsKey && key.isBlank()) throw IllegalStateException("Informe a chave de API do provedor ${meta.label} em IA → Configurar.")

        return when (config.provider) {
            "gemini" -> callGemini(config.model.ifBlank { meta.defaultModel }, key, system, prompt)
            "anthropic" -> callAnthropic(config.model.ifBlank { meta.defaultModel }, key, system, prompt)
            "ollama" -> callOllama(config.baseUrl.ifBlank { "http://127.0.0.1:11434" }, config.model.ifBlank { meta.defaultModel }, system, prompt)
            "openrouter" -> callOpenAiCompatible("https://openrouter.ai/api/v1/chat/completions", config.model.ifBlank { meta.defaultModel }, key, system, prompt)
            else -> {
                val base = config.baseUrl.trimEnd('/').ifBlank { "https://api.openai.com/v1" }
                val url = if (base.endsWith("/chat/completions")) base else "$base/chat/completions"
                callOpenAiCompatible(url, config.model.ifBlank { meta.defaultModel }, key, system, prompt)
            }
        }
    }

    private suspend fun callGemini(model: String, key: String, system: String, prompt: String): String {
        val url = "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$key"
        val body = JsonObject(
            mapOf(
                "systemInstruction" to JsonObject(mapOf("parts" to JsonArray(listOf(JsonObject(mapOf("text" to JsonPrimitive(system))))))),
                "contents" to JsonArray(listOf(JsonObject(mapOf("parts" to JsonArray(listOf(JsonObject(mapOf("text" to JsonPrimitive(prompt))))))))),
            ),
        ).toString().toByteArray()
        val res = http.execute("POST", url, mapOf("Content-Type" to "application/json"), body)
        if (res.status !in 200..299) throw IllegalStateException("Gemini respondeu ${res.status}: ${res.body.decodeToString().take(180)}")
        val root = json.parseToJsonElement(res.body.decodeToString()).jsonObject
        return root["candidates"]?.jsonArray?.firstOrNull()?.jsonObject?.get("content")?.jsonObject?.get("parts")?.jsonArray?.firstOrNull()?.jsonObject?.get("text")?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Resposta vazia do Gemini.")
    }

    private suspend fun callAnthropic(model: String, key: String, system: String, prompt: String): String {
        val body = JsonObject(
            mapOf(
                "model" to JsonPrimitive(model),
                "max_tokens" to JsonPrimitive(2048),
                "system" to JsonPrimitive(system),
                "messages" to JsonArray(listOf(JsonObject(mapOf("role" to JsonPrimitive("user"), "content" to JsonPrimitive(prompt))))),
            ),
        ).toString().toByteArray()
        val res = http.execute("POST", "https://api.anthropic.com/v1/messages", mapOf("Content-Type" to "application/json", "x-api-key" to key, "anthropic-version" to "2023-06-01"), body)
        if (res.status !in 200..299) throw IllegalStateException("Claude respondeu ${res.status}: ${res.body.decodeToString().take(180)}")
        val root = json.parseToJsonElement(res.body.decodeToString()).jsonObject
        return root["content"]?.jsonArray?.firstOrNull()?.jsonObject?.get("text")?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Resposta vazia do Claude.")
    }

    private suspend fun callOpenAiCompatible(url: String, model: String, key: String, system: String, prompt: String): String {
        val body = JsonObject(
            mapOf(
                "model" to JsonPrimitive(model),
                "messages" to JsonArray(
                    listOf(
                        JsonObject(mapOf("role" to JsonPrimitive("system"), "content" to JsonPrimitive(system))),
                        JsonObject(mapOf("role" to JsonPrimitive("user"), "content" to JsonPrimitive(prompt))),
                    ),
                ),
            ),
        ).toString().toByteArray()
        val headers = buildMap {
            put("Content-Type", "application/json")
            if (key.isNotBlank()) put("Authorization", "Bearer $key")
        }
        val res = http.execute("POST", url, headers, body)
        if (res.status !in 200..299) throw IllegalStateException("API respondeu ${res.status}: ${res.body.decodeToString().take(180)}")
        val root = json.parseToJsonElement(res.body.decodeToString()).jsonObject
        return root["choices"]?.jsonArray?.firstOrNull()?.jsonObject?.get("message")?.jsonObject?.get("content")?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Resposta vazia da API.")
    }

    private suspend fun callOllama(baseUrl: String, model: String, system: String, prompt: String): String {
        val url = "${baseUrl.trimEnd('/')}/api/chat"
        val body = JsonObject(
            mapOf(
                "model" to JsonPrimitive(model),
                "stream" to JsonPrimitive(false),
                "messages" to JsonArray(
                    listOf(
                        JsonObject(mapOf("role" to JsonPrimitive("system"), "content" to JsonPrimitive(system))),
                        JsonObject(mapOf("role" to JsonPrimitive("user"), "content" to JsonPrimitive(prompt))),
                    ),
                ),
            ),
        ).toString().toByteArray()
        val res = http.execute("POST", url, mapOf("Content-Type" to "application/json"), body)
        if (res.status !in 200..299) throw IllegalStateException("Ollama respondeu ${res.status}")
        val root = json.parseToJsonElement(res.body.decodeToString()).jsonObject
        return root["message"]?.jsonObject?.get("content")?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Resposta vazia do Ollama.")
    }

    /** Transcrição de áudio na nuvem compatível com Groq/OpenAI Whisper API (multipart/form-data). */
    suspend fun transcribeAudio(config: AiConfig, fileName: String, audioBytes: ByteArray): String {
        val key = keys.load("stt").orEmpty().ifBlank { keys.load("openai").orEmpty() }
        if (key.isBlank()) throw IllegalStateException("Informe a chave de transcrição (Groq/OpenAI) em IA → Transcrição.")
        val boundary = "tramotakStt${System.currentTimeMillis().toString(36)}"
        val head = buildString {
            append("--$boundary\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n${config.sttModel}\r\n")
            append("--$boundary\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\npt\r\n")
            append("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$fileName\"\r\nContent-Type: application/octet-stream\r\n\r\n")
        }.toByteArray()
        val tail = "\r\n--$boundary--\r\n".toByteArray()
        val res = http.execute(
            "POST",
            config.sttEndpoint.ifBlank { "https://api.groq.com/openai/v1/audio/transcriptions" },
            mapOf("Authorization" to "Bearer $key", "Content-Type" to "multipart/form-data; boundary=$boundary"),
            head + audioBytes + tail,
        )
        if (res.status !in 200..299) throw IllegalStateException("Transcrição falhou (${res.status}): ${res.body.decodeToString().take(160)}")
        return json.parseToJsonElement(res.body.decodeToString()).jsonObject["text"]?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Resposta de transcrição sem texto.")
    }

    /** Gera flashcards a partir APENAS do conteúdo (nunca nomes/títulos). */
    suspend fun generateFlashcards(config: AiConfig, content: String, count: Int = 5): List<GeneratedCard> {
        val prompt = "Gere exatamente $count flashcards objetivos em JSON puro (array de objetos com campos \"front\" e \"back\") sobre o conteúdo abaixo:\n\n${content.take(40_000)}"
        val raw = complete(config, CONTENT_RULES, prompt)
        return parseFlashcards(raw)
    }

    /** Gera revisão rápida pós-aula (3 a 5 questões de múltipla escolha sobre o assunto). */
    suspend fun generateQuiz(config: AiConfig, content: String, count: Int = 4): List<GeneratedQuiz> {
        val prompt = "Gere exatamente $count questões de múltipla escolha (4 alternativas cada) em JSON puro: array de objetos " +
            "{\"statement\":...,\"options\":[...],\"correctIndex\":0..3,\"explanation\":...} sobre o conteúdo abaixo:\n\n${content.take(40_000)}"
        val raw = complete(config, CONTENT_RULES, prompt)
        return parseQuiz(raw)
    }

    fun parseFlashcards(raw: String): List<GeneratedCard> {
        val slice = extractJsonArray(raw) ?: return emptyList()
        return runCatching {
            json.parseToJsonElement(slice).jsonArray.mapNotNull { el ->
                val o = el.jsonObject
                val f = o["front"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                val b = o["back"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                if (f.isNotEmpty() && b.isNotEmpty()) GeneratedCard(f, b) else null
            }
        }.getOrDefault(emptyList())
    }

    fun parseQuiz(raw: String): List<GeneratedQuiz> {
        val slice = extractJsonArray(raw) ?: return emptyList()
        return runCatching {
            json.parseToJsonElement(slice).jsonArray.mapNotNull { el ->
                val o = el.jsonObject
                val s = o["statement"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                val opts = o["options"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull?.trim() }?.filter { it.isNotEmpty() }.orEmpty()
                val idx = o["correctIndex"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 0
                val exp = o["explanation"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                if (s.isNotEmpty() && opts.size >= 2) GeneratedQuiz(s, opts, idx.coerceIn(0, opts.lastIndex), exp) else null
            }
        }.getOrDefault(emptyList())
    }

    private fun extractJsonArray(raw: String): String? {
        val start = raw.indexOf('[')
        val end = raw.lastIndexOf(']')
        return if (start >= 0 && end > start) raw.substring(start, end + 1) else null
    }
}
