package io.github.gabrielwaltrich.tramotak.data

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Banco local do app. As chaves são as mesmas da sincronização (docs/SYNC.md §2): o curso é a pasta do Drive
 * (`gdrive:<id>`), a aula é (curso, caminho relativo). Assim nenhum id inteiro precisa ser traduzido entre dispositivos.
 */
@Entity(tableName = "courses")
data class CourseEntity(
    @PrimaryKey val rootId: String,
    val title: String,
    val structure: String,
    val numbering: String,
    val addedAt: Long,
    val lastOpenedAt: Long? = null,
    /** Imagem escolhida pelo usuário (arquivo no armazenamento do app); só neste aparelho. */
    val coverPath: String? = null,
)

@Entity(tableName = "modules", indices = [Index("courseId")])
data class ModuleEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val courseId: String,
    val parentId: Long?,
    val title: String,
    val relPath: String,
    val position: Int,
)

@Entity(tableName = "lessons", primaryKeys = ["courseId", "relPath"], indices = [Index("courseId", "moduleId")])
data class LessonEntity(
    val courseId: String,
    val relPath: String,
    val moduleId: Long?,
    val title: String,
    val kind: String,
    val position: Int,
    val fileId: String,
    val size: Long,
    val version: String,
    val durationSec: Double? = null,
)

@Entity(tableName = "assets", primaryKeys = ["courseId", "relPath"], indices = [Index("courseId", "lessonRel")])
data class AssetEntity(
    val courseId: String,
    val relPath: String,
    val lessonRel: String,
    val kind: String,
    val lang: String?,
    val fileId: String,
    val size: Long,
)

@Entity(tableName = "progress", primaryKeys = ["courseId", "lessonRel"])
data class ProgressEntity(
    val courseId: String,
    val lessonRel: String,
    val positionSec: Double = 0.0,
    val durationSec: Double? = null,
    val completedAt: Long? = null,
    val favorite: Boolean = false,
    val lastWatchedAt: Long? = null,
)

@Entity(tableName = "notes", indices = [Index("courseId", "lessonRel")])
data class NoteEntity(
    @PrimaryKey val syncId: String,
    val courseId: String,
    val lessonRel: String,
    val timestampSec: Double?,
    val body: String,
    val page: Int? = null,
    val asset: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
)

/** Última operação de cada linha: fila de envio (sent = false) e "versão" da linha para decidir conflitos. */
@Entity(tableName = "sync_log", primaryKeys = ["e", "k"], indices = [Index("sent")])
data class SyncLogEntity(val e: String, val k: String, val op: String, val hlc: String, val d: String?, val sent: Boolean)

@Entity(tableName = "sync_deferred", primaryKeys = ["e", "k"])
data class SyncDeferredEntity(val e: String, val k: String, val op: String, val hlc: String, val d: String?)

@Entity(tableName = "sync_cursor", primaryKeys = ["deviceId", "file"])
data class SyncCursorEntity(val deviceId: String, val file: String)

@Entity(tableName = "kv")
data class KvEntity(@PrimaryKey val key: String, val value: String)

// ── Flashcards (locais por enquanto: a sincronização de baralhos/cartas/revisões ainda não está no Android) ──

@Entity(tableName = "decks")
data class DeckEntity(
    @PrimaryKey val id: String,
    val name: String,
    val retention: Double = 0.9,
    val newPerDay: Int = 20,
    val reviewsPerDay: Int = 200,
    val createdAt: Long,
)

@Entity(tableName = "cards", indices = [Index("deckId", "due")])
data class CardEntity(
    @PrimaryKey val id: String,
    val deckId: String,
    val front: String,
    val back: String,
    val state: String = "new",
    val step: Int = 0,
    val intervalDays: Int = 0,
    val due: Long = 0,
    val reps: Int = 0,
    val lapses: Int = 0,
    val lastReviewAt: Long? = null,
    val stability: Double? = null,
    val difficulty: Double? = null,
    val createdAt: Long,
)

@Entity(tableName = "reviews", indices = [Index("cardId"), Index("reviewedAt")])
data class ReviewEntity(
    @PrimaryKey val id: String,
    val cardId: String,
    val rating: Int,
    val reviewedAt: Long,
    val stateBefore: String,
    val intervalBefore: Int,
)

data class DeckCounts(val deckId: String, val total: Int, val fresh: Int, val due: Int)
