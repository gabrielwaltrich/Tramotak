package io.github.gabrielwaltrich.tramotak.questions

import io.github.gabrielwaltrich.tramotak.data.QuestionEntity
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.text.Normalizer
import kotlin.math.floor

/**
 * Questões e simulados: 5 tipos (single, multiple, truefalse, short, essay), correção e import/export JSON, CSV e GIFT.
 * Porta fiel de `src/shared/questions.ts` e `src/main/importers/questions.ts`.
 */
@Serializable
data class QuestionOption(val id: String, val text: String)

@Serializable
data class QuestionKeyData(
    val type: String,
    val correct: String? = null,
    val correctList: List<String> = emptyList(),
    val correctBool: Boolean? = null,
    val accepted: List<String> = emptyList(),
    val reference: String = "",
)

@Serializable
data class QuestionAnswerData(
    val type: String,
    val choice: String? = null,
    val choices: List<String> = emptyList(),
    val value: Boolean? = null,
    val text: String = "",
)

data class QuestionDraft(
    val type: String,
    val statement: String,
    val options: List<QuestionOption> = emptyList(),
    val key: QuestionKeyData,
    val explanation: String = "",
    val topic: String = "",
    val difficulty: Int = 3,
    val points: Double = 1.0,
)

data class GradeResult(
    /** null = aguardando correção manual (dissertativa). */
    val correct: Boolean?,
    val points: Double,
)

data class ParsedQuestions(
    val title: String?,
    val description: String,
    val questions: List<QuestionDraft>,
    val skipped: Int,
)

object QuestionEngine {
    val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val prettyJson = Json { prettyPrint = true }
    private const val LETTERS = "abcdefghijklmnopqrstuvwxyz"

    val TYPE_LABELS = mapOf(
        "single" to "Múltipla escolha",
        "multiple" to "Múltipla resposta",
        "truefalse" to "Verdadeiro ou falso",
        "short" to "Resposta curta",
        "essay" to "Dissertativa",
    )

    fun normalizeText(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase().replace(Regex("\\s+"), " ").trim()

    fun isAnswered(a: QuestionAnswerData?): Boolean {
        if (a == null) return false
        return when (a.type) {
            "single" -> a.choice != null
            "multiple" -> a.choices.isNotEmpty()
            "truefalse" -> a.value != null
            "short", "essay" -> a.text.isNotBlank()
            else -> false
        }
    }

    fun grade(key: QuestionKeyData, points: Double, answer: QuestionAnswerData?): GradeResult {
        val wrong = GradeResult(false, 0.0)
        val right = GradeResult(true, points)
        if (key.type == "essay") return if (isAnswered(answer)) GradeResult(null, 0.0) else wrong
        if (answer == null || answer.type != key.type || !isAnswered(answer)) return wrong
        return when (key.type) {
            "single" -> if (answer.choice == key.correct) right else wrong
            "multiple" -> {
                val chosen = answer.choices.toSet()
                if (chosen.size == key.correctList.size && key.correctList.all { it in chosen }) right else wrong
            }
            "truefalse" -> if (answer.value == key.correctBool) right else wrong
            "short" -> {
                val given = normalizeText(answer.text)
                if (key.accepted.any { normalizeText(it) == given }) right else wrong
            }
            else -> wrong
        }
    }

    fun parseOptions(optionsJson: String): List<QuestionOption> =
        runCatching { json.decodeFromString<List<QuestionOption>>(optionsJson) }.getOrDefault(emptyList())

    fun parseKey(keyJson: String): QuestionKeyData =
        runCatching { json.decodeFromString<QuestionKeyData>(keyJson) }.getOrDefault(QuestionKeyData("essay"))

    fun parseAnswer(answerJson: String): QuestionAnswerData? =
        runCatching { json.decodeFromString<QuestionAnswerData>(answerJson) }.getOrNull()

    fun validate(d: QuestionDraft): QuestionDraft {
        val stmt = d.statement.trim()
        require(stmt.isNotEmpty()) { "O enunciado não pode ficar vazio" }
        require(d.type in TYPE_LABELS) { "Tipo de questão inválido" }
        val baseDiff = d.difficulty.coerceIn(1, 5)
        val basePts = d.points.coerceIn(0.5, 100.0)
        return when (d.type) {
            "single", "multiple" -> {
                val opts = d.options.mapIndexed { i, o -> QuestionOption(o.id.ifBlank { "o${i + 1}" }, o.text.trim()) }.filter { it.text.isNotEmpty() }
                require(opts.size >= 2) { "Inclua pelo menos duas alternativas" }
                val ids = opts.map { it.id }.toSet()
                if (d.type == "single") {
                    require(d.key.correct in ids) { "Marque a alternativa correta" }
                    d.copy(statement = stmt, options = opts, key = QuestionKeyData("single", correct = d.key.correct), difficulty = baseDiff, points = basePts)
                } else {
                    val corr = d.key.correctList.distinct().filter { it in ids }
                    require(corr.isNotEmpty()) { "Marque pelo menos uma alternativa correta" }
                    d.copy(statement = stmt, options = opts, key = QuestionKeyData("multiple", correctList = corr), difficulty = baseDiff, points = basePts)
                }
            }
            "truefalse" -> {
                require(d.key.correctBool != null) { "Escolha se é verdadeira ou falsa" }
                d.copy(statement = stmt, options = emptyList(), key = QuestionKeyData("truefalse", correctBool = d.key.correctBool), difficulty = baseDiff, points = basePts)
            }
            "short" -> {
                val acc = d.key.accepted.map { it.trim() }.filter { it.isNotEmpty() }
                require(acc.isNotEmpty()) { "Informe pelo menos uma resposta aceita" }
                d.copy(statement = stmt, options = emptyList(), key = QuestionKeyData("short", accepted = acc), difficulty = baseDiff, points = basePts)
            }
            else -> d.copy(statement = stmt, options = emptyList(), key = QuestionKeyData("essay", reference = d.key.reference.trim()), difficulty = baseDiff, points = basePts)
        }
    }

    /** Converte símbolos LaTeX comuns (`$...$`, `$$...$$`) para Unicode legível em texto nativo Compose. */
    fun formatMathText(text: String): String {
        val replacements = listOf(
            "\\alpha" to "α", "\\beta" to "β", "\\gamma" to "γ", "\\delta" to "δ", "\\Delta" to "Δ",
            "\\theta" to "θ", "\\lambda" to "λ", "\\mu" to "μ", "\\pi" to "π", "\\sigma" to "σ", "\\Sigma" to "Σ",
            "\\omega" to "ω", "\\Omega" to "Ω", "\\infty" to "∞", "\\neq" to "≠", "\\le" to "≤", "\\leq" to "≤",
            "\\ge" to "≥", "\\geq" to "≥", "\\approx" to "≈", "\\times" to "×", "\\cdot" to "·", "\\pm" to "±",
            "\\sqrt" to "√", "\\rightarrow" to "→", "\\to" to "→", "\\leftarrow" to "←", "\\Rightarrow" to "⇒",
            "\\in" to "∈", "\\notin" to "∉", "\\subset" to "⊂", "\\cup" to "∪", "\\cap" to "∩",
            "\\sum" to "∑", "\\int" to "∫", "\\partial" to "∂", "\\nabla" to "∇",
            "^2" to "²", "^3" to "³", "^n" to "ⁿ", "_0" to "₀", "_1" to "₁", "_2" to "₂",
        )
        return Regex("\\$\\$([\\s\\S]+?)\\$\\$|\\$([^$\\n]+?)\\$").replace(text) { m ->
            var inner = (m.groupValues[1].ifEmpty { m.groupValues[2] }).trim()
            inner = Regex("\\\\frac\\{([^{}]+)\\}\\{([^{}]+)\\}").replace(inner, "($1)/($2)")
            for ((k, v) in replacements) inner = inner.replace(k, v)
            inner.replace("{", "").replace("}", "")
        }
    }

    // ── JSON (compatível com desktop `tramotak-questions`) ──

    fun exportJson(bankTitle: String, description: String, questions: List<QuestionEntity>): String {
        val qArr = JsonArray(questions.map { q ->
            val opts = parseOptions(q.optionsJson)
            val key = parseKey(q.keyJson)
            val keyObj = when (key.type) {
                "single" -> JsonObject(mapOf("type" to JsonPrimitive("single"), "correct" to JsonPrimitive(key.correct ?: "")))
                "multiple" -> JsonObject(mapOf("type" to JsonPrimitive("multiple"), "correct" to JsonArray(key.correctList.map(::JsonPrimitive))))
                "truefalse" -> JsonObject(mapOf("type" to JsonPrimitive("truefalse"), "correct" to JsonPrimitive(key.correctBool == true)))
                "short" -> JsonObject(mapOf("type" to JsonPrimitive("short"), "accepted" to JsonArray(key.accepted.map(::JsonPrimitive))))
                else -> JsonObject(mapOf("type" to JsonPrimitive("essay"), "reference" to JsonPrimitive(key.reference)))
            }
            JsonObject(
                mapOf(
                    "type" to JsonPrimitive(q.type),
                    "statement" to JsonPrimitive(q.statement),
                    "options" to JsonArray(opts.map { JsonObject(mapOf("id" to JsonPrimitive(it.id), "text" to JsonPrimitive(it.text))) }),
                    "key" to keyObj,
                    "explanation" to JsonPrimitive(q.explanation),
                    "topic" to JsonPrimitive(q.topic),
                    "difficulty" to JsonPrimitive(q.difficulty),
                    "points" to JsonPrimitive(q.points),
                ),
            )
        })
        val root = JsonObject(
            mapOf(
                "format" to JsonPrimitive("tramotak-questions"),
                "version" to JsonPrimitive(1),
                "bank" to JsonObject(mapOf("title" to JsonPrimitive(bankTitle), "description" to JsonPrimitive(description))),
                "questions" to qArr,
            ),
        )
        return prettyJson.encodeToString(JsonObject.serializer(), root)
    }

    fun parseJson(content: String): ParsedQuestions {
        val el = json.parseToJsonElement(content)
        val arr = if (el is JsonArray) el else el.jsonObject["questions"]?.jsonArray ?: throw IllegalArgumentException("JSON sem lista de questões")
        val bank = if (el is JsonObject) el["bank"] as? JsonObject else null
        val valid = mutableListOf<QuestionDraft>()
        var skipped = 0
        for (item in arr) {
            val o = item as? JsonObject
            if (o == null) { skipped++; continue }
            val parsed = runCatching {
                val type = o["type"]?.jsonPrimitive?.contentOrNull ?: ""
                val opts = (o["options"] as? JsonArray)?.mapIndexed { i, x ->
                    val xo = x.jsonObject
                    QuestionOption(xo["id"]?.jsonPrimitive?.contentOrNull ?: "o${i + 1}", xo["text"]?.jsonPrimitive?.contentOrNull ?: "")
                }.orEmpty()
                val ko = o["key"]!!.jsonObject
                val key = when (type) {
                    "single" -> QuestionKeyData("single", correct = ko["correct"]?.jsonPrimitive?.contentOrNull)
                    "multiple" -> QuestionKeyData("multiple", correctList = (ko["correct"] as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty())
                    "truefalse" -> QuestionKeyData("truefalse", correctBool = ko["correct"]?.jsonPrimitive?.booleanOrNull)
                    "short" -> QuestionKeyData("short", accepted = (ko["accepted"] as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty())
                    else -> QuestionKeyData("essay", reference = ko["reference"]?.jsonPrimitive?.contentOrNull ?: "")
                }
                validate(
                    QuestionDraft(
                        type = type,
                        statement = o["statement"]?.jsonPrimitive?.contentOrNull ?: "",
                        options = opts,
                        key = key,
                        explanation = o["explanation"]?.jsonPrimitive?.contentOrNull ?: "",
                        topic = o["topic"]?.jsonPrimitive?.contentOrNull ?: "",
                        difficulty = o["difficulty"]?.jsonPrimitive?.intOrNull ?: 3,
                        points = o["points"]?.jsonPrimitive?.doubleOrNull ?: 1.0,
                    ),
                )
            }.getOrNull()
            if (parsed != null) valid += parsed else skipped++
        }
        return ParsedQuestions(bank?.get("title")?.jsonPrimitive?.contentOrNull, bank?.get("description")?.jsonPrimitive?.contentOrNull ?: "", valid, skipped)
    }

    // ── CSV ──

    fun parseCsv(content: String): ParsedQuestions {
        val text = content.removePrefix("\uFEFF")
        val firstLine = text.lineSequence().firstOrNull() ?: ""
        val sep = if (firstLine.count { it == ';' } >= firstLine.count { it == ',' }) ';' else ','
        val rows = parseCsvRows(text, sep)
        if (rows.isEmpty()) throw IllegalArgumentException("CSV vazio")
        val header = rows[0].map(::normalizeText)
        val hasHeader = "enunciado" in header || "statement" in header
        fun col(name: String, fb: Int) = if (hasHeader) header.indexOf(name).takeIf { it >= 0 } ?: fb else fb
        val cType = col("tipo", 0); val cStmt = col("enunciado", 1); val cOpts = col("alternativas", 2)
        val cCorr = col("correta", 3); val cExp = col("explicacao", 4); val cTopic = col("topico", 5)
        val cDiff = col("dificuldade", 6); val cPts = col("pontos", 7)

        val aliases = mapOf(
            "single" to "single", "multipla" to "single", "multipla escolha" to "single", "unica" to "single",
            "multiple" to "multiple", "multipla resposta" to "multiple", "multiplas" to "multiple",
            "truefalse" to "truefalse", "vf" to "truefalse", "verdadeiro ou falso" to "truefalse", "verdadeiro/falso" to "truefalse",
            "short" to "short", "curta" to "short", "resposta curta" to "short",
            "essay" to "essay", "dissertativa" to "essay", "aberta" to "essay",
        )
        val out = mutableListOf<QuestionDraft>()
        var skipped = 0
        for (r in if (hasHeader) rows.drop(1) else rows) {
            fun get(i: Int) = r.getOrNull(i)?.trim() ?: ""
            val type = aliases[normalizeText(get(cType))]
            if (type == null) { skipped++; continue }
            val texts = get(cOpts).takeIf { it.isNotEmpty() }?.split('|')?.map { it.trim() }.orEmpty()
            val opts = texts.mapIndexed { i, t -> QuestionOption("o${i + 1}", t) }.filter { it.text.isNotEmpty() }
            val corr = get(cCorr)
            fun optIdx(tok: String): Int {
                val t = tok.trim()
                if (t.length == 1 && t[0].isLetter()) return LETTERS.indexOf(t[0].lowercaseChar())
                t.toIntOrNull()?.let { return it - 1 }
                return texts.indexOfFirst { normalizeText(it) == normalizeText(t) }
            }
            val key = when (type) {
                "single" -> QuestionKeyData("single", correct = "o${optIdx(corr) + 1}")
                "multiple" -> QuestionKeyData("multiple", correctList = corr.split(Regex("[|,]")).map { "o${optIdx(it) + 1}" })
                "truefalse" -> {
                    val v = normalizeText(corr)
                    val b = when (v) { "v", "verdadeiro", "true", "t", "1", "sim" -> true; "f", "falso", "false", "0", "nao" -> false; else -> null }
                    QuestionKeyData("truefalse", correctBool = b)
                }
                "short" -> QuestionKeyData("short", accepted = corr.split('|'))
                else -> QuestionKeyData("essay", reference = corr)
            }
            val draft = runCatching {
                validate(
                    QuestionDraft(
                        type = type,
                        statement = get(cStmt),
                        options = opts,
                        key = key,
                        explanation = get(cExp),
                        topic = get(cTopic),
                        difficulty = get(cDiff).toIntOrNull() ?: 3,
                        points = get(cPts).replace(',', '.').toDoubleOrNull() ?: 1.0,
                    ),
                )
            }.getOrNull()
            if (draft != null) out += draft else skipped++
        }
        return ParsedQuestions(null, "", out, skipped)
    }

    private fun parseCsvRows(text: String, sep: Char): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val field = StringBuilder()
        var quoted = false
        var i = 0
        while (i < text.length) {
            val c = text[i]
            when {
                quoted && c == '"' && i + 1 < text.length && text[i + 1] == '"' -> { field.append('"'); i++ }
                quoted && c == '"' -> quoted = false
                quoted -> field.append(c)
                c == '"' -> quoted = true
                c == sep -> { row += field.toString(); field.clear() }
                c == '\n' || c == '\r' -> {
                    if (c == '\r' && i + 1 < text.length && text[i + 1] == '\n') i++
                    row += field.toString(); field.clear()
                    if (row.any { it.isNotBlank() }) rows += row
                    row = mutableListOf()
                }
                else -> field.append(c)
            }
            i++
        }
        row += field.toString()
        if (row.any { it.isNotBlank() }) rows += row
        return rows
    }

    fun exportCsv(questions: List<QuestionEntity>): String {
        fun esc(v: String): String = if (v.any { it == ';' || it == '"' || it == '\n' || it == '\r' }) "\"${v.replace("\"", "\"\"")}\"" else v
        val sb = StringBuilder("\uFEFFtipo;enunciado;alternativas;correta;explicacao;topico;dificuldade;pontos\r\n")
        for (q in questions) {
            val opts = parseOptions(q.optionsJson)
            val key = parseKey(q.keyJson)
            fun letter(id: String) = opts.indexOfFirst { it.id == id }.takeIf { it >= 0 }?.let { LETTERS.getOrNull(it)?.uppercaseChar()?.toString() } ?: ""
            val corr = when (key.type) {
                "single" -> letter(key.correct ?: "")
                "multiple" -> key.correctList.joinToString("|", transform = ::letter)
                "truefalse" -> if (key.correctBool == true) "V" else "F"
                "short" -> key.accepted.joinToString("|")
                else -> key.reference
            }
            sb.append(listOf(q.type, q.statement, opts.joinToString("|") { it.text }, corr, q.explanation, q.topic, q.difficulty.toString(), q.points.toString()).joinToString(";", transform = ::esc))
            sb.append("\r\n")
        }
        return sb.toString()
    }

    // ── GIFT (Moodle) ──

    private fun unescapeGift(s: String): String = s.replace("\\n", "\n").replace(Regex("\\\\([:=~#{}\\\\])"), "$1").trim()
    private fun escapeGift(s: String): String = s.replace(Regex("([:=~#{}\\\\])"), "\\\\$1").replace("\n", "\\n")

    fun parseGift(content: String): ParsedQuestions {
        val cleaned = content.removePrefix("\uFEFF").lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
        val blocks = cleaned.split(Regex("\\n\\s*\\n"))
        val out = mutableListOf<QuestionDraft>()
        var skipped = 0
        var topic = ""
        for (rawBlock in blocks) {
            var block = rawBlock.trim()
            if (block.isEmpty()) continue
            val cat = Regex("^\\\$CATEGORY:\\s*(.+)$", RegexOption.MULTILINE).find(block)
            if (cat != null) {
                topic = cat.groupValues[1].trim().split('/').filter { it.isNotBlank() }.lastOrNull()?.replace(Regex("^\\\$\\w+\\\$"), "") ?: ""
                block = block.replace(cat.value, "").trim()
                if (block.isEmpty()) continue
            }
            block = block.replace(Regex("^::(.*?)::", RegexOption.DOT_MATCHES_ALL), "").replace(Regex("^\\[(html|markdown|plain|moodle)\\]", RegexOption.IGNORE_CASE), "").trim()
            val close = block.lastIndexOf('}')
            val open = if (close > 0) block.lastIndexOf('{', close) else -1
            if (open < 0 || close < 0) { skipped++; continue }
            val stmt = unescapeGift((block.substring(0, open) + " " + block.substring(close + 1)).replace(Regex("\\s+"), " "))
            var body = block.substring(open + 1, close).trim()
            var explanation = ""
            val genIdx = body.indexOf("####")
            if (genIdx >= 0) {
                explanation = unescapeGift(body.substring(genIdx + 4))
                body = body.substring(0, genIdx).trim()
            }
            val parsed = runCatching {
                when {
                    body.isEmpty() -> validate(QuestionDraft("essay", stmt, emptyList(), QuestionKeyData("essay"), explanation, topic))
                    Regex("^(T|TRUE|F|FALSE)(\\s*#.*)?$", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)).matches(body) ->
                        validate(QuestionDraft("truefalse", stmt, emptyList(), QuestionKeyData("truefalse", correctBool = body.startsWith("T", true)), explanation, topic))
                    body.startsWith("#") || body.contains("->") -> null
                    else -> {
                        val parts = mutableListOf<Pair<Char, String>>()
                        val cur = StringBuilder()
                        var sep: Char? = null
                        var i = 0
                        while (i < body.length) {
                            if (body[i] == '\\' && i + 1 < body.length) { cur.append(body[i]).append(body[i + 1]); i += 2; continue }
                            if (body[i] == '=' || body[i] == '~') {
                                if (sep != null) parts += sep to cur.toString()
                                sep = body[i]; cur.clear()
                            } else cur.append(body[i])
                            i++
                        }
                        if (sep != null) parts += sep to cur.toString()
                        val ans = parts.map { (sp, raw) ->
                            val clean = raw.substringBefore('#').trim()
                            val wm = Regex("^%(-?\\d+(?:\\.\\d+)?)%").find(clean)
                            val weight = wm?.groupValues?.get(1)?.toDoubleOrNull()
                            val txt = unescapeGift(clean.replace(Regex("^%-?\\d+(?:\\.\\d+)?%"), ""))
                            Triple(sp == '=' || (weight != null && weight > 0), sp, txt)
                        }
                        if (ans.isEmpty()) null
                        else if (ans.none { it.second == '~' }) validate(QuestionDraft("short", stmt, emptyList(), QuestionKeyData("short", accepted = ans.map { it.third }), explanation, topic))
                        else {
                            val opts = ans.mapIndexed { idx, a -> QuestionOption("o${idx + 1}", a.third) }
                            val corr = ans.mapIndexedNotNull { idx, a -> if (a.first) "o${idx + 1}" else null }
                            if (corr.size > 1 || ans.any { it.second == '~' && it.first }) validate(QuestionDraft("multiple", stmt, opts, QuestionKeyData("multiple", correctList = corr), explanation, topic))
                            else validate(QuestionDraft("single", stmt, opts, QuestionKeyData("single", correct = corr.firstOrNull()), explanation, topic))
                        }
                    }
                }
            }.getOrNull()
            if (parsed != null) out += parsed else skipped++
        }
        return ParsedQuestions(null, "", out, skipped)
    }

    fun exportGift(questions: List<QuestionEntity>): String {
        val out = mutableListOf<String>()
        var curTopic: String? = null
        for (q in questions.sortedWith(compareBy({ it.topic }, { it.createdAt }))) {
            if (q.topic != curTopic) {
                curTopic = q.topic
                if (curTopic.isNotEmpty()) out += "\$CATEGORY: $curTopic"
            }
            val opts = parseOptions(q.optionsJson)
            val key = parseKey(q.keyJson)
            val fb = if (q.explanation.isNotBlank()) " ####${escapeGift(q.explanation)}" else ""
            val body = when (key.type) {
                "truefalse" -> if (key.correctBool == true) "TRUE" else "FALSE"
                "short" -> key.accepted.joinToString(" ") { "=${escapeGift(it)}" }
                "essay" -> ""
                "single" -> opts.joinToString(" ") { "${if (it.id == key.correct) '=' else '~'}${escapeGift(it.text)}" }
                else -> {
                    val share = floor(100.0 / key.correctList.size.coerceAtLeast(1) * 100000.0) / 100000.0
                    opts.joinToString(" ") { "~%${if (it.id in key.correctList) share else -100}%${escapeGift(it.text)}" }
                }
            }
            out += "${escapeGift(q.statement)} {$body$fb}"
        }
        return out.joinToString("\n\n") + "\n"
    }
}
