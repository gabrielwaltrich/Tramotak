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
