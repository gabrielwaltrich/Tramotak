package io.github.gabrielwaltrich.tramotak.data

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Banco local do app. As chaves são as mesmas da sincronização (docs/SYNC.md §2): o curso é a pasta do Drive
 * (`gdrive:<id>`), a aula é (curso, caminho relativo), demais entidades usam UUID de 32 hex.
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

// ── Flashcards (P2 + sync P11) ──────────────────────────────────────────────

@Entity(tableName = "decks")
data class DeckEntity(
    @PrimaryKey val id: String,
    val name: String,
    val retention: Double = 0.9,
    val newPerDay: Int = 20,
    val reviewsPerDay: Int = 200,
    val createdAt: Long,
    val description: String = "",
    val courseId: String? = null,
    val learningStepsMin: String = "1,10",
    val relearningStepsMin: String = "10",
    val maxIntervalDays: Int = 36500,
    val updatedAt: Long = 0,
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
    val sourceCourseId: String? = null,
    val sourceLessonRel: String? = null,
    val sourceTimestampSec: Double? = null,
    val schedBaseJson: String? = null,
    val updatedAt: Long = 0,
)

@Entity(tableName = "reviews", indices = [Index("cardId"), Index("reviewedAt")])
data class ReviewEntity(
    @PrimaryKey val id: String,
    val cardId: String,
    val rating: Int,
    val reviewedAt: Long,
    val stateBefore: String,
    val intervalBefore: Int,
    val intervalAfter: Int = 0,
    val easeAfter: Double = 2.5,
    val stabilityAfter: Double? = null,
    val difficultyAfter: Double? = null,
    val durationMs: Int = 0,
)

data class DeckCounts(val deckId: String, val total: Int, val fresh: Int, val due: Int)

// ── Sessões de estudo (P3 + P4 + P11) ───────────────────────────────────────

@Entity(tableName = "study_sessions", indices = [Index("startedAt")])
data class StudySessionEntity(
    @PrimaryKey val id: String,
    val courseId: String? = null,
    val lessonRel: String? = null,
    val startedAt: Long,
    val endedAt: Long,
    val seconds: Int,
    /** Origem: "video", "flashcards", "pdf", "pomodoro", "questions". */
    val source: String = "video",
)

// ── Planner e planos de estudo (P5 + P11) ───────────────────────────────────

@Entity(tableName = "tasks", indices = [Index("dueDate"), Index("planId")])
data class TaskEntity(
    @PrimaryKey val id: String,
    val title: String,
    val notes: String = "",
    /** 'AAAA-MM-DD' no fuso local, ou null se sem data. */
    val dueDate: String? = null,
    /** 'todo', 'doing', 'done'. */
    val status: String = "todo",
    val planId: String? = null,
    val courseId: String? = null,
    /** 'HH:mm' para lembrete diário opcional. */
    val reminderTime: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "study_plans", indices = [Index("courseId")])
data class StudyPlanEntity(
    @PrimaryKey val id: String,
    val courseId: String,
    val settingsJson: String,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "plan_lessons", primaryKeys = ["planId", "courseId", "lessonRel"], indices = [Index("taskId")])
data class PlanLessonEntity(
    val planId: String,
    val taskId: String,
    val courseId: String,
    val lessonRel: String,
    val position: Int,
)

// ── Questões e simulados (P6 + P11) ─────────────────────────────────────────

@Entity(tableName = "question_banks")
data class QuestionBankEntity(
    @PrimaryKey val id: String,
    val title: String,
    val description: String = "",
    val courseId: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "questions", indices = [Index("bankId")])
data class QuestionEntity(
    @PrimaryKey val id: String,
    val bankId: String,
    /** 'single', 'multiple', 'truefalse', 'short', 'essay'. */
    val type: String,
    val statement: String,
    val optionsJson: String = "[]",
    val keyJson: String,
    val explanation: String = "",
    val topic: String = "",
    val difficulty: Int = 3,
    val points: Double = 1.0,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "attempts", indices = [Index("bankId")])
data class AttemptEntity(
    @PrimaryKey val id: String,
    val bankId: String,
    val title: String,
    val startedAt: Long,
    val finishedAt: Long? = null,
    val timeLimitSec: Int? = null,
    val totalPoints: Double = 0.0,
    val earnedPoints: Double = 0.0,
)

@Entity(tableName = "attempt_answers", indices = [Index("attemptId")])
data class AttemptAnswerEntity(
    @PrimaryKey val id: String,
    val attemptId: String,
    val questionId: String,
    val answerJson: String,
    /** null = aguardando correção manual (dissertativa); 1 = certa; 0 = errada. */
    val correct: Int? = null,
    val points: Double = 0.0,
)

// ── Cadernos (P7 + P11) ─────────────────────────────────────────────────────

@Entity(tableName = "notebooks")
data class NotebookEntity(
    @PrimaryKey val id: String,
    val title: String,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "notebook_pages", indices = [Index("notebookId")])
data class NotebookPageEntity(
    @PrimaryKey val id: String,
    val notebookId: String,
    val title: String,
    val contentMd: String = "",
    val drawingJson: String = "[]",
    val position: Int = 0,
    val createdAt: Long,
    val updatedAt: Long,
)

// ── Mapas mentais (P8 + P11) ────────────────────────────────────────────────

@Entity(tableName = "mindmaps")
data class MindMapEntity(
    @PrimaryKey val id: String,
    val title: String,
    val dataJson: String,
    val createdAt: Long,
    val updatedAt: Long,
)

// ── PDF grifos (P9 + P11) ───────────────────────────────────────────────────

@Entity(tableName = "pdf_highlights", indices = [Index("courseId", "lessonRel")])
data class PdfHighlightEntity(
    @PrimaryKey val id: String,
    val courseId: String,
    val lessonRel: String,
    val assetRel: String? = null,
    val page: Int,
    val rectsJson: String = "[]",
    val text: String = "",
    val color: String = "yellow",
    val createdAt: Long,
)

// ── Transcrições locais, revisões pós-aula e arquivos offline (P10) ─────────

@Entity(tableName = "lesson_transcripts", primaryKeys = ["courseId", "lessonRel"])
data class LessonTranscriptEntity(
    val courseId: String,
    val lessonRel: String,
    val text: String,
    val updatedAt: Long,
)

@Entity(tableName = "lesson_reviews", indices = [Index("courseId", "lessonRel")])
data class LessonReviewEntity(
    @PrimaryKey val id: String,
    val courseId: String,
    val lessonRel: String,
    val questionsJson: String,
    val answersJson: String,
    val total: Int,
    val correct: Int? = null,
    val createdAt: Long,
    val finishedAt: Long? = null,
)

@Entity(tableName = "offline_files", primaryKeys = ["courseId", "relPath"])
data class OfflineFileEntity(
    val courseId: String,
    val relPath: String,
    val fileId: String,
    val localPath: String,
    val bytes: Long,
    val downloadedAt: Long,
)
