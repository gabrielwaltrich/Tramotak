package io.github.gabrielwaltrich.tramotak.srs

import android.database.sqlite.SQLiteDatabase
import io.github.gabrielwaltrich.tramotak.data.CardEntity
import io.github.gabrielwaltrich.tramotak.data.DeckEntity
import io.github.gabrielwaltrich.tramotak.data.ReviewEntity
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Importação e exportação de flashcards compatível com o Anki e com o desktop:
 * - `.apkg` clássico (`collection.anki2`, esquema 11) — lido por Anki, AnkiDroid, AnkiMobile e Tramotak desktop.
 * - Texto com tabulação ou `;` (com cabeçalhos `#separator:tab`, `#deck column:4`, `#tags column:5`).
 * - Também utilitários para etapas de aprendizado/reaprendizado (`1,10` / `1m 10m 1h`).
 */
object AnkiCodec {
    private const val FIELD_SEP = "\u001f"
    private const val MODEL_ID = 1_729_170_000_001L
    private const val DECK_ID_BASE = 1_729_170_000_000_000L
    private const val DAY = 86_400L
    private const val MAX_CARD_FIELD = 20_000

    data class ImportedCard(val front: String, val back: String)
    data class ParsedDeck(val title: String, val cards: List<ImportedCard>)

    // ── Etapas de aprendizado/reaprendizado (mesma regra de src/shared/srs.ts) ──

    /** Lê "1, 10", "1m 10m", "10m 1h" em minutos. Lista vazia é válida (vai direto para dias). */
    fun parseSteps(raw: String): List<Double>? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return emptyList()
        val tokens = trimmed.split(Regex("[,\\s]+")).filter { it.isNotEmpty() }
        val out = mutableListOf<Double>()
        for (tok in tokens.take(10)) {
            val m = Regex("^(\\d+(?:[.,]\\d+)?)([smhd])?$", RegexOption.IGNORE_CASE).matchEntire(tok) ?: return null
            val num = m.groupValues[1].replace(',', '.').toDoubleOrNull() ?: return null
            if (num <= 0.0) return null
            val unit = m.groupValues[2].lowercase()
            val minutes = when (unit) {
                "s" -> num / 60.0
                "h" -> num * 60.0
                "d" -> num * 1440.0
                else -> num
            }
            out += min(1440.0, (minutes * 100.0).roundToInt() / 100.0)
        }
        return out
    }

    fun formatSteps(steps: List<Double>): String = steps.joinToString(", ") { s ->
        when {
            s >= 60.0 && s % 60.0 == 0.0 -> "${(s / 60.0).toInt()}h"
            s % 1.0 == 0.0 -> "${s.toInt()}m"
            else -> "${s}m"
        }
    }

    fun encodeSteps(steps: List<Double>): String = steps.joinToString(",") {
        if (it % 1.0 == 0.0) it.toInt().toString() else it.toString()
    }

    // ── HTML / Cloze (porta de src/main/importers/html.ts) ──

    fun htmlToText(html: String): String {
        var s = html
            .replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
            .replace(Regex("</(div|p|li|tr|h[1-6])>", RegexOption.IGNORE_CASE), "\n")
            .replace(Regex("<[^>]+>"), "")
            .replace("&nbsp;", " ")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&amp;", "&")
        s = s.replace(Regex("[ \\t]+\\n"), "\n").replace(Regex("\\n{3,}"), "\n\n")
        return s.trim()
    }

    private val CLOZE_RE = Regex("\\{\\{c\\d+::(.*?)(?:::(.*?))?\\}\\}")

    private fun splitCloze(text: String): ImportedCard? {
        if (!CLOZE_RE.containsMatchIn(text)) return null
        val answers = mutableListOf<String>()
        val front = CLOZE_RE.replace(text) { m ->
            answers += m.groupValues[1].trim()
            val hint = m.groupValues[2].trim()
            if (hint.isNotEmpty()) "[$hint]" else "[...]"
        }
        return ImportedCard(front.trim(), answers.joinToString(" · "))
    }

    private fun cardFromFields(fields: List<String>): ImportedCard? {
        val first = htmlToText(fields.getOrElse(0) { "" })
        val second = htmlToText(fields.getOrElse(1) { "" })
        val cloze = splitCloze(first)
        val front = (cloze?.front ?: first).trim()
        val back = if (cloze != null) listOf(cloze.back, second).filter { it.isNotBlank() }.joinToString("\n\n") else second.trim()
        if (front.isEmpty()) return null
        return ImportedCard(front.take(MAX_CARD_FIELD), back.take(MAX_CARD_FIELD))
    }

    // ── Importação de texto (.txt / .tsv / .csv) ──

    fun parseText(content: String, fallbackTitle: String = "Baralho importado"): ParsedDeck {
        val clean = content.removePrefix("\uFEFF")
        val lines = clean.split(Regex("\\r?\\n"))
        val useTab = lines.any { it.contains('\t') }
        val sep = if (useTab) '\t' else ';'
        val cards = mutableListOf<ImportedCard>()
        for (line in lines) {
            if (line.isBlank() || line.startsWith("#")) continue
            val cols = line.split(sep)
            val front = cols.getOrElse(0) { "" }
            val back = if (useTab) cols.getOrElse(1) { "" } else cols.drop(1).joinToString(sep.toString())
            val hasHtml = Regex("<[a-z]", RegexOption.IGNORE_CASE).containsMatchIn(line)
            val card = cardFromFields(if (hasHtml) listOf(front, back) else listOf(escapeHtml(front), escapeHtml(back)))
            if (card != null) cards += card
        }
        return ParsedDeck(fallbackTitle.ifBlank { "Baralho importado" }, cards)
    }

    // ── Importação de .apkg ──

    /** Lê um arquivo `.apkg` (ZIP com `collection.anki21` ou `collection.anki2`). */
    fun parseApkg(bytes: ByteArray, cacheDir: File, fallbackTitle: String = "Baralho importado"): ParsedDeck {
        val entries = mutableMapOf<String, ByteArray>()
        ZipInputStream(ByteArrayInputStream(bytes)).use { zis ->
            var entry = zis.nextEntry
            while (entry != null) {
                if (!entry.isDirectory && entry.name in setOf("collection.anki21", "collection.anki2", "collection.anki21b")) {
                    entries[entry.name] = zis.readBytes()
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }
        val dbBytes = entries["collection.anki21"] ?: entries["collection.anki2"]
            ?: if (entries.containsKey("collection.anki21b")) throw IllegalArgumentException("Este .apkg usa o formato compactado anki21b (zstd). Exporte no Anki marcando 'compatibilidade com versões antigas'.")
            else throw IllegalArgumentException("Pacote do Anki sem coleção (collection.anki2).")

        val tmp = File.createTempFile("tramotak-apkg-", ".sqlite", cacheDir)
        try {
            tmp.writeBytes(dbBytes)
            val db = SQLiteDatabase.openDatabase(tmp.absolutePath, null, SQLiteDatabase.OPEN_READONLY)
            try {
                val cards = mutableListOf<ImportedCard>()
                db.rawQuery("SELECT flds FROM notes ORDER BY id", null).use { c ->
                    while (c.moveToNext()) {
                        val fields = (c.getString(0) ?: "").split(FIELD_SEP)
                        cardFromFields(fields)?.let { cards += it }
                    }
                }
                val title = mainDeckName(db) ?: fallbackTitle.ifBlank { "Baralho importado" }
                return ParsedDeck(title, cards)
            } finally {
                db.close()
            }
        } finally {
            tmp.delete()
        }
    }

    private fun mainDeckName(db: SQLiteDatabase): String? {
        val topDid = db.rawQuery("SELECT did, COUNT(*) AS n FROM cards GROUP BY did ORDER BY n DESC LIMIT 1", null).use { c ->
            if (c.moveToFirst()) c.getLong(0) else null
        } ?: return null
        val hasDecksTable = db.rawQuery("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'decks'", null).use { it.moveToFirst() }
        val raw = if (hasDecksTable) {
            db.rawQuery("SELECT name FROM decks WHERE id = ?", arrayOf(topDid.toString())).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } else {
            val colJson = db.rawQuery("SELECT decks FROM col LIMIT 1", null).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            } ?: return null
            runCatching {
                Json.parseToJsonElement(colJson).jsonObject[topDid.toString()]?.jsonObject?.get("name")?.jsonPrimitive?.content
            }.getOrNull()
        }
        if (raw.isNullOrBlank() || raw == "Default" || raw == "Padrão") return null
        return raw.replace("\u001f", "::").split("::").joinToString(" › ")
    }

    // ── Exportação .apkg e texto (compatível com Anki e desktop) ──

    fun toAnkiHtml(text: String): String = escapeHtml(text).replace(Regex("\\r?\\n"), "<br>")
    private fun escapeHtml(text: String): String = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    private fun stripHtml(html: String): String = html.replace("<br>", " ").replace(Regex("<[^>]+>"), "")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").trim()

    private fun sha1Hex(text: String): String = MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

    private fun fieldChecksum(html: String): Long = sha1Hex(stripHtml(html)).take(8).toLong(16)

    private fun guidFor(deviceId: String, cardId: String): String {
        val digest = MessageDigest.getInstance("SHA-1").digest("tramotak:$deviceId:$cardId".toByteArray())
        return Base64.getEncoder().encodeToString(digest).take(10)
    }

    fun buildText(deck: DeckEntity, cards: List<CardEntity>, sourceOf: (CardEntity) -> String = { "" }): String {
        val deckName = deck.name.replace("::", " › ")
        fun cell(s: String) = toAnkiHtml(s.replace('\t', ' '))
        val sb = StringBuilder("#separator:tab\n#html:true\n#deck column:4\n#tags column:5\n")
        for (c in cards) {
            sb.append(listOf(cell(c.front), cell(c.back), cell(sourceOf(c)), cell(deckName), "Tramotak").joinToString("\t"))
            sb.append('\n')
        }
        return sb.toString()
    }

    fun buildApkg(
        deck: DeckEntity,
        cards: List<CardEntity>,
        reviews: List<ReviewEntity>,
        cacheDir: File,
        deviceId: String,
        includeSchedule: Boolean = true,
        now: Long = System.currentTimeMillis() / 1000,
        sourceOf: (CardEntity) -> String = { "" },
    ): ByteArray {
        val tmp = File.createTempFile("tramotak-export-", ".anki2", cacheDir)
        try {
            val db = SQLiteDatabase.openOrCreateDatabase(tmp, null)
            try {
                createAnkiSchema(db)
                val today = Fsrs.startOfLocalDay(now)
                val ankiDeckId = DECK_ID_BASE + (deck.id.hashCode().toLong() and 0x7FFF_FFFFL) + 1
                val deckTitle = deck.name.replace("::", " › ").replace("\"", "\\\"")
                val confJson = """{"activeDecks":[1],"curDeck":1,"newSpread":0,"collapseTime":1200,"timeLim":0,"estTimes":true,"dueCounts":true,"curModel":"$MODEL_ID","nextPos":1,"sortType":"noteFld","sortBackwards":false,"addToCur":true,"schedVer":2}"""
                val decksJson = """{"1":{"id":1,"name":"Default","mod":$now,"usn":-1,"lrnToday":[0,0],"revToday":[0,0],"newToday":[0,0],"timeToday":[0,0],"collapsed":false,"browserCollapsed":false,"desc":"","dyn":0,"conf":1,"extendNew":0,"extendRev":0},"$ankiDeckId":{"id":$ankiDeckId,"name":"$deckTitle","mod":$now,"usn":-1,"lrnToday":[0,0],"revToday":[0,0],"newToday":[0,0],"timeToday":[0,0],"collapsed":false,"browserCollapsed":false,"desc":"","dyn":0,"conf":1,"extendNew":0,"extendRev":0}}"""
                val modelsJson = """{"$MODEL_ID":{"id":$MODEL_ID,"name":"Tramotak (Frente, Verso, Fonte)","type":0,"mod":$now,"usn":-1,"sortf":0,"did":$ankiDeckId,"tmpls":[{"name":"Cartão 1","ord":0,"qfmt":"{{Frente}}","afmt":"{{FrontSide}}\\n\\n<hr id=answer>\\n\\n{{Verso}}\\n\\n{{#Fonte}}<div class=\\"fonte\\">{{Fonte}}</div>{{/Fonte}}","did":null,"bqfmt":"","bafmt":""}],"flds":[{"name":"Frente","ord":0,"sticky":false,"rtl":false,"font":"Arial","size":20,"media":[]},{"name":"Verso","ord":1,"sticky":false,"rtl":false,"font":"Arial","size":20,"media":[]},{"name":"Fonte","ord":2,"sticky":false,"rtl":false,"font":"Arial","size":20,"media":[]}],"css":".card{font-family:system-ui,sans-serif;font-size:22px;text-align:center;}","latexPre":"","latexPost":"","latexsvg":false,"req":[[0,"any",[0]]],"tags":[],"vers":[]}}"""
                val dconfJson = """{"1":{"id":1,"name":"Default","replayq":true,"lapse":{"delays":[10],"mult":0,"minInt":1,"leechFails":8,"leechAction":1},"rev":{"perDay":${deck.reviewsPerDay},"ease4":1.3,"fuzz":0.05,"minSpace":1,"ivlFct":1,"maxIvl":${deck.maxIntervalDays},"bury":false,"hardFactor":1.2},"timer":0,"maxTaken":60,"usn":0,"new":{"perDay":${deck.newPerDay},"delays":[1,10],"separate":true,"ints":[1,4,7],"initialFactor":2500,"bury":false,"order":1},"mod":0,"autoplay":true,"dyn":false}}"""
                db.execSQL(
                    "INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')",
                    arrayOf(today, now * 1000, now * 1000, confJson, modelsJson, decksJson, dconfJson),
                )
                val baseId = now * 1000
                val cardIdMap = mutableMapOf<String, Long>()
                var position = 0
                db.beginTransaction()
                try {
                    cards.forEachIndexed { idx, card ->
                        val fields = listOf(toAnkiHtml(card.front), toAnkiHtml(card.back), toAnkiHtml(sourceOf(card)))
                        val nid = baseId + idx
                        val cid = baseId + idx
                        cardIdMap[card.id] = cid
                        db.execSQL(
                            "INSERT INTO notes VALUES (?, ?, ?, ?, -1, ' Tramotak ', ?, ?, ?, 0, '')",
                            arrayOf(nid, guidFor(deviceId, card.id), MODEL_ID, now, fields.joinToString(FIELD_SEP), stripHtml(fields[0]), fieldChecksum(fields[0])),
                        )
                        val isNew = !includeSchedule || card.state == "new"
                        val type: Int
                        val queue: Int
                        val due: Long
                        val ivl: Int
                        val left: Int
                        val data: String
                        if (isNew) {
                            type = 0; queue = 0; due = (++position).toLong(); ivl = 0; left = 0; data = ""
                        } else {
                            val dueDay = ((Fsrs.startOfLocalDay(card.due) - today) / DAY)
                            data = if (card.stability != null && card.difficulty != null) {
                                val lrt = card.lastReviewAt?.let { ""","lrt":$it""" } ?: ""
                                """{"s":${"%.4f".format(java.util.Locale.US, card.stability)},"d":${"%.4f".format(java.util.Locale.US, card.difficulty)}$lrt}"""
                            } else ""
                            when (card.state) {
                                "review" -> { type = 2; queue = 2; due = dueDay; ivl = max(1, card.intervalDays); left = 0 }
                                "relearning" -> { type = 3; queue = if (dueDay >= 1) 3 else 1; due = if (dueDay >= 1) dueDay else card.due; ivl = max(1, card.intervalDays); left = 1001 }
                                else -> { type = 1; queue = if (dueDay >= 1) 3 else 1; due = if (dueDay >= 1) dueDay else card.due; ivl = 0; left = 1001 }
                            }
                        }
                        val factor = if (isNew) 0 else 2500
                        db.execSQL(
                            "INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)",
                            arrayOf(cid, nid, ankiDeckId, now, type, queue, due, ivl, factor, if (isNew) 0 else card.reps, if (isNew) 0 else card.lapses, left, data),
                        )
                    }
                    if (includeSchedule) {
                        val used = mutableSetOf<Long>()
                        for (r in reviews) {
                            val cid = cardIdMap[r.cardId] ?: continue
                            var rid = r.reviewedAt * 1000
                            while (!used.add(rid)) rid++
                            val revType = when (r.stateBefore) {
                                "new", "learning" -> 0
                                "relearning" -> 2
                                else -> 1
                            }
                            db.execSQL(
                                "INSERT INTO revlog VALUES (?, ?, -1, ?, ?, ?, ?, ?, ?)",
                                arrayOf(rid, cid, r.rating.coerceIn(1, 4), r.intervalAfter, r.intervalBefore, (r.easeAfter * 1000).roundToInt(), r.durationMs.coerceIn(0, 60_000), revType),
                            )
                        }
                    }
                    db.setTransactionSuccessful()
                } finally {
                    db.endTransaction()
                }
            } finally {
                db.close()
            }
            val dbBytes = tmp.readBytes()
            val out = ByteArrayOutputStream()
            ZipOutputStream(out).use { zos ->
                zos.putNextEntry(ZipEntry("collection.anki2"))
                zos.write(dbBytes)
                zos.closeEntry()
                zos.putNextEntry(ZipEntry("media"))
                zos.write("{}".toByteArray())
                zos.closeEntry()
            }
            return out.toByteArray()
        } finally {
            tmp.delete()
        }
    }

    private fun createAnkiSchema(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null)")
        db.execSQL("CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null)")
        db.execSQL("CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null)")
        db.execSQL("CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null)")
        db.execSQL("CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null)")
        db.execSQL("PRAGMA user_version = 11")
    }
}
