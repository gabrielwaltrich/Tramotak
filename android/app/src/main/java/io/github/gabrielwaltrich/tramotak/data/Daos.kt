package io.github.gabrielwaltrich.tramotak.data

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

data class CourseCount(val courseId: String, val n: Int)

@Dao
interface LibraryDao {
    @Query("SELECT * FROM courses ORDER BY COALESCE(lastOpenedAt, addedAt) DESC")
    fun courses(): Flow<List<CourseEntity>>

    @Query("SELECT * FROM courses")
    suspend fun allCoursesSnapshot(): List<CourseEntity>

    @Query("SELECT * FROM courses WHERE rootId = :id")
    suspend fun course(id: String): CourseEntity?

    @Query("SELECT * FROM modules WHERE courseId = :course ORDER BY position")
    suspend fun modules(course: String): List<ModuleEntity>

    @Query("SELECT * FROM lessons WHERE courseId = :course ORDER BY position")
    suspend fun lessons(course: String): List<LessonEntity>

    @Query("SELECT * FROM lessons")
    suspend fun allLessonsSnapshot(): List<LessonEntity>

    @Query("SELECT * FROM lessons WHERE courseId = :course AND relPath = :rel")
    suspend fun lesson(course: String, rel: String): LessonEntity?

    @Query("SELECT * FROM assets WHERE courseId = :course AND lessonRel = :rel")
    suspend fun assets(course: String, rel: String): List<AssetEntity>

    @Query("SELECT COUNT(*) FROM lessons WHERE courseId = :course")
    fun lessonCount(course: String): Flow<Int>

    @Query("SELECT courseId, COUNT(*) AS n FROM lessons GROUP BY courseId")
    fun lessonCounts(): Flow<List<CourseCount>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putCourse(course: CourseEntity)

    @Insert
    suspend fun putModule(module: ModuleEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putLessons(lessons: List<LessonEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putAssets(assets: List<AssetEntity>)

    @Query("DELETE FROM modules WHERE courseId = :course")
    suspend fun clearModules(course: String)

    @Query("DELETE FROM lessons WHERE courseId = :course")
    suspend fun clearLessons(course: String)

    @Query("DELETE FROM assets WHERE courseId = :course")
    suspend fun clearAssets(course: String)

    @Query("UPDATE courses SET coverPath = :path WHERE rootId = :id")
    suspend fun setCoverPath(id: String, path: String?)

    @Query("UPDATE courses SET lastOpenedAt = :at WHERE rootId = :id")
    suspend fun touch(id: String, at: Long)

    @Query("UPDATE lessons SET durationSec = :duration WHERE courseId = :course AND relPath = :rel")
    suspend fun setDuration(course: String, rel: String, duration: Double)

    @Query("DELETE FROM courses WHERE rootId = :id")
    suspend fun deleteCourseRow(id: String)

    @Query("DELETE FROM progress WHERE courseId = :id")
    suspend fun deleteProgress(id: String)

    @Query("DELETE FROM notes WHERE courseId = :id")
    suspend fun deleteNotes(id: String)

    @Query("DELETE FROM pdf_highlights WHERE courseId = :id")
    suspend fun deletePdfHighlights(id: String)

    @Query("DELETE FROM offline_files WHERE courseId = :id")
    suspend fun deleteOfflineFiles(id: String)

    @Transaction
    suspend fun deleteCourse(id: String) {
        deleteProgress(id)
        deleteNotes(id)
        deletePdfHighlights(id)
        deleteOfflineFiles(id)
        clearAssets(id)
        clearLessons(id)
        clearModules(id)
        deleteCourseRow(id)
    }
}

@Dao
interface StudyDao {
    @Query("SELECT * FROM progress WHERE courseId = :course")
    fun progressOfCourse(course: String): Flow<List<ProgressEntity>>

    @Query("SELECT * FROM progress WHERE completedAt IS NOT NULL")
    fun allCompleted(): Flow<List<ProgressEntity>>

    @Query("SELECT * FROM progress WHERE courseId = :course AND lessonRel = :rel")
    suspend fun progress(course: String, rel: String): ProgressEntity?

    @Query("SELECT * FROM progress WHERE lastWatchedAt IS NOT NULL ORDER BY lastWatchedAt DESC LIMIT 1")
    fun lastWatched(): Flow<ProgressEntity?>

    @Query("SELECT * FROM progress WHERE lastWatchedAt IS NOT NULL ORDER BY lastWatchedAt DESC LIMIT 1")
    suspend fun lastWatchedNow(): ProgressEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putProgress(progress: ProgressEntity)

    @Query("SELECT * FROM notes WHERE courseId = :course AND lessonRel = :rel ORDER BY COALESCE(page, 0), timestampSec, createdAt")
    fun notesOfLesson(course: String, rel: String): Flow<List<NoteEntity>>

    @Query("SELECT * FROM notes ORDER BY updatedAt DESC")
    fun allNotes(): Flow<List<NoteEntity>>

    @Query("SELECT * FROM notes")
    suspend fun allNotesSnapshot(): List<NoteEntity>

    @Query("SELECT * FROM notes WHERE syncId = :id")
    suspend fun note(id: String): NoteEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putNote(note: NoteEntity)

    @Query("SELECT syncId FROM notes WHERE courseId = :course")
    suspend fun noteIdsOfCourse(course: String): List<String>

    @Query("DELETE FROM notes WHERE syncId = :id")
    suspend fun deleteNote(id: String)
}

@Dao
interface SyncDao {
    @Query("SELECT hlc FROM sync_log WHERE e = :e AND k = :k")
    suspend fun version(e: String, k: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putLog(entry: SyncLogEntity)

    @Query("SELECT * FROM sync_log WHERE sent = 0 ORDER BY hlc LIMIT :limit")
    suspend fun pending(limit: Int): List<SyncLogEntity>

    @Query("SELECT * FROM sync_log ORDER BY hlc")
    suspend fun allLog(): List<SyncLogEntity>

    @Query("SELECT COUNT(*) FROM sync_log WHERE sent = 0")
    fun pendingCount(): Flow<Int>

    @Query("UPDATE sync_log SET sent = 1 WHERE e = :e AND k = :k AND hlc = :hlc")
    suspend fun markSent(e: String, k: String, hlc: String)

    @Query("UPDATE sync_log SET sent = 0")
    suspend fun markAllUnsent()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putDeferred(entry: SyncDeferredEntity)

    @Query("DELETE FROM sync_deferred WHERE e = :e AND k = :k")
    suspend fun deleteDeferred(e: String, k: String)

    @Query("SELECT * FROM sync_deferred ORDER BY hlc")
    suspend fun deferred(): List<SyncDeferredEntity>

    @Query("SELECT COUNT(*) FROM sync_cursor WHERE deviceId = :device AND file = :file")
    suspend fun seen(device: String, file: String): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun markSeen(cursor: SyncCursorEntity)

    @Query("SELECT value FROM kv WHERE `key` = :key")
    suspend fun kv(key: String): String?

    @Query("SELECT value FROM kv WHERE `key` = :key")
    fun kvFlow(key: String): Flow<String?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putKv(entry: KvEntity)

    @Query("DELETE FROM kv WHERE `key` = :key")
    suspend fun deleteKv(key: String)
}

@Dao
interface FlashDao {
    @Query("SELECT * FROM decks ORDER BY createdAt")
    fun decks(): Flow<List<DeckEntity>>

    @Query("SELECT * FROM decks ORDER BY createdAt")
    suspend fun decksSnapshot(): List<DeckEntity>

    @Query("SELECT * FROM decks WHERE id = :id")
    suspend fun deck(id: String): DeckEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putDeck(deck: DeckEntity)

    @Query("""SELECT deckId, COUNT(*) AS total,
        SUM(CASE WHEN state = 'new' THEN 1 ELSE 0 END) AS fresh,
        SUM(CASE WHEN state != 'new' AND due <= :now THEN 1 ELSE 0 END) AS due
        FROM cards GROUP BY deckId""")
    fun counts(now: Long): Flow<List<DeckCounts>>

    @Query("SELECT COUNT(*) FROM cards WHERE state != 'new' AND due <= :now")
    fun dueTotal(now: Long): Flow<Int>

    @Query("SELECT COUNT(*) FROM cards WHERE state = 'new'")
    fun newTotal(): Flow<Int>

    @Query("SELECT COUNT(*) FROM cards WHERE (state != 'new' AND due <= :now) OR state = 'new'")
    suspend fun dueAndNewNow(now: Long): Int

    @Query("SELECT * FROM cards WHERE deckId = :deck ORDER BY createdAt DESC")
    fun cardsOf(deck: String): Flow<List<CardEntity>>

    @Query("SELECT * FROM cards WHERE deckId = :deck ORDER BY createdAt")
    suspend fun cardsOfSnapshot(deck: String): List<CardEntity>

    @Query("SELECT * FROM cards")
    suspend fun allCardsSnapshot(): List<CardEntity>

    @Query("SELECT * FROM cards WHERE deckId = :deck AND state != 'new' AND due <= :now ORDER BY due LIMIT :limit")
    suspend fun dueCards(deck: String, now: Long, limit: Int): List<CardEntity>

    @Query("SELECT * FROM cards WHERE deckId = :deck AND state = 'new' ORDER BY createdAt LIMIT :limit")
    suspend fun newCards(deck: String, limit: Int): List<CardEntity>

    @Query("SELECT COUNT(*) FROM reviews r JOIN cards c ON c.id = r.cardId WHERE c.deckId = :deck AND r.stateBefore = 'new' AND r.reviewedAt >= :since")
    suspend fun newStudiedSince(deck: String, since: Long): Int

    @Query("SELECT COUNT(*) FROM reviews r JOIN cards c ON c.id = r.cardId WHERE c.deckId = :deck AND r.stateBefore != 'new' AND r.reviewedAt >= :since")
    suspend fun reviewedSince(deck: String, since: Long): Int

    @Query("SELECT * FROM cards WHERE id = :id")
    suspend fun card(id: String): CardEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putCard(card: CardEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putReview(review: ReviewEntity)

    @Query("SELECT * FROM reviews WHERE id = :id")
    suspend fun review(id: String): ReviewEntity?

    @Query("SELECT * FROM reviews WHERE cardId = :cardId ORDER BY reviewedAt, id")
    suspend fun reviewsOfCard(cardId: String): List<ReviewEntity>

    @Query("SELECT r.* FROM reviews r JOIN cards c ON c.id = r.cardId WHERE c.deckId = :deckId ORDER BY r.reviewedAt, r.id")
    suspend fun reviewsOfDeck(deckId: String): List<ReviewEntity>

    @Query("DELETE FROM reviews WHERE id = :id")
    suspend fun deleteReview(id: String)

    @Query("DELETE FROM cards WHERE id = :id")
    suspend fun deleteCard(id: String)

    @Query("DELETE FROM reviews WHERE cardId = :id")
    suspend fun deleteReviewsOfCard(id: String)

    @Query("DELETE FROM cards WHERE deckId = :deck")
    suspend fun deleteCardsOfDeck(deck: String)

    @Query("DELETE FROM decks WHERE id = :id")
    suspend fun deleteDeckRow(id: String)

    @Query("SELECT COUNT(*) FROM reviews WHERE reviewedAt >= :since")
    fun reviewsSince(since: Long): Flow<Int>

    @Query("SELECT COUNT(*) FROM reviews WHERE reviewedAt >= :since")
    suspend fun reviewsSinceNow(since: Long): Int
}

@Dao
interface SessionDao {
    @Query("SELECT * FROM study_sessions ORDER BY startedAt DESC")
    fun all(): Flow<List<StudySessionEntity>>

    @Query("SELECT * FROM study_sessions WHERE startedAt >= :since ORDER BY startedAt DESC")
    suspend fun since(since: Long): List<StudySessionEntity>

    @Query("SELECT * FROM study_sessions WHERE id = :id")
    suspend fun byId(id: String): StudySessionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(session: StudySessionEntity)

    @Query("SELECT COALESCE(SUM(seconds), 0) FROM study_sessions WHERE startedAt >= :since")
    fun secondsSince(since: Long): Flow<Int>
}

@Dao
interface PlannerDao {
    @Query("SELECT * FROM tasks ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, COALESCE(dueDate, '9999-99-99'), createdAt")
    fun tasks(): Flow<List<TaskEntity>>

    @Query("SELECT * FROM tasks WHERE id = :id")
    suspend fun task(id: String): TaskEntity?

    @Query("SELECT * FROM tasks WHERE planId = :planId ORDER BY dueDate")
    suspend fun tasksOfPlan(planId: String): List<TaskEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putTask(task: TaskEntity)

    @Query("DELETE FROM tasks WHERE id = :id")
    suspend fun deleteTask(id: String)

    @Query("DELETE FROM tasks WHERE planId = :planId AND status != 'done'")
    suspend fun deletePendingPlanTasks(planId: String)

    @Query("DELETE FROM tasks WHERE planId = :planId")
    suspend fun deleteTasksOfPlan(planId: String)

    @Query("SELECT * FROM study_plans ORDER BY updatedAt DESC")
    fun plans(): Flow<List<StudyPlanEntity>>

    @Query("SELECT * FROM study_plans WHERE courseId = :courseId LIMIT 1")
    suspend fun planOfCourse(courseId: String): StudyPlanEntity?

    @Query("SELECT * FROM study_plans WHERE id = :id")
    suspend fun plan(id: String): StudyPlanEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putPlan(plan: StudyPlanEntity)

    @Query("DELETE FROM study_plans WHERE id = :id")
    suspend fun deletePlan(id: String)

    @Query("SELECT * FROM plan_lessons WHERE planId = :planId ORDER BY position")
    suspend fun planLessons(planId: String): List<PlanLessonEntity>

    @Query("SELECT * FROM plan_lessons WHERE taskId = :taskId ORDER BY position")
    suspend fun lessonsOfTask(taskId: String): List<PlanLessonEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putPlanLessons(items: List<PlanLessonEntity>)

    @Query("DELETE FROM plan_lessons WHERE planId = :planId")
    suspend fun clearPlanLessons(planId: String)

    @Query("DELETE FROM plan_lessons WHERE taskId = :taskId")
    suspend fun clearTaskLessons(taskId: String)
}

@Dao
interface QuestionDao {
    @Query("SELECT * FROM question_banks ORDER BY updatedAt DESC")
    fun banks(): Flow<List<QuestionBankEntity>>

    @Query("SELECT * FROM question_banks")
    suspend fun banksSnapshot(): List<QuestionBankEntity>

    @Query("SELECT * FROM question_banks WHERE id = :id")
    suspend fun bank(id: String): QuestionBankEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putBank(bank: QuestionBankEntity)

    @Query("DELETE FROM question_banks WHERE id = :id")
    suspend fun deleteBankRow(id: String)

    @Query("SELECT * FROM questions WHERE bankId = :bankId ORDER BY createdAt DESC")
    fun questionsOf(bankId: String): Flow<List<QuestionEntity>>

    @Query("SELECT * FROM questions WHERE bankId = :bankId ORDER BY createdAt")
    suspend fun questionsSnapshot(bankId: String): List<QuestionEntity>

    @Query("SELECT * FROM questions")
    suspend fun allQuestionsSnapshot(): List<QuestionEntity>

    @Query("SELECT * FROM questions WHERE id = :id")
    suspend fun question(id: String): QuestionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putQuestion(q: QuestionEntity)

    @Query("DELETE FROM questions WHERE id = :id")
    suspend fun deleteQuestion(id: String)

    @Query("DELETE FROM questions WHERE bankId = :bankId")
    suspend fun deleteQuestionsOfBank(bankId: String)

    @Query("SELECT * FROM attempts WHERE bankId = :bankId ORDER BY startedAt DESC")
    fun attemptsOf(bankId: String): Flow<List<AttemptEntity>>

    @Query("SELECT * FROM attempts WHERE id = :id")
    suspend fun attempt(id: String): AttemptEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putAttempt(attempt: AttemptEntity)

    @Query("SELECT * FROM attempt_answers WHERE attemptId = :attemptId")
    suspend fun answersOf(attemptId: String): List<AttemptAnswerEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putAnswer(answer: AttemptAnswerEntity)
}

@Dao
interface NotebookDao {
    @Query("SELECT * FROM notebooks ORDER BY updatedAt DESC")
    fun notebooks(): Flow<List<NotebookEntity>>

    @Query("SELECT * FROM notebooks")
    suspend fun notebooksSnapshot(): List<NotebookEntity>

    @Query("SELECT * FROM notebooks WHERE id = :id")
    suspend fun notebook(id: String): NotebookEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putNotebook(nb: NotebookEntity)

    @Query("DELETE FROM notebooks WHERE id = :id")
    suspend fun deleteNotebookRow(id: String)

    @Query("SELECT * FROM notebook_pages WHERE notebookId = :notebookId ORDER BY position, updatedAt DESC")
    fun pagesOf(notebookId: String): Flow<List<NotebookPageEntity>>

    @Query("SELECT * FROM notebook_pages")
    suspend fun allPagesSnapshot(): List<NotebookPageEntity>

    @Query("SELECT * FROM notebook_pages WHERE id = :id")
    suspend fun page(id: String): NotebookPageEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putPage(page: NotebookPageEntity)

    @Query("DELETE FROM notebook_pages WHERE id = :id")
    suspend fun deletePage(id: String)

    @Query("DELETE FROM notebook_pages WHERE notebookId = :notebookId")
    suspend fun deletePagesOfNotebook(notebookId: String)
}

@Dao
interface MindMapDao {
    @Query("SELECT * FROM mindmaps ORDER BY updatedAt DESC")
    fun mindMaps(): Flow<List<MindMapEntity>>

    @Query("SELECT * FROM mindmaps")
    suspend fun snapshot(): List<MindMapEntity>

    @Query("SELECT * FROM mindmaps WHERE id = :id")
    suspend fun mindMap(id: String): MindMapEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(map: MindMapEntity)

    @Query("DELETE FROM mindmaps WHERE id = :id")
    suspend fun delete(id: String)
}

@Dao
interface PdfDao {
    @Query("SELECT * FROM pdf_highlights WHERE courseId = :course AND lessonRel = :lesson AND ((:asset IS NULL AND assetRel IS NULL) OR assetRel = :asset) ORDER BY page, createdAt")
    fun highlights(course: String, lesson: String, asset: String?): Flow<List<PdfHighlightEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putHighlight(h: PdfHighlightEntity)

    @Query("DELETE FROM pdf_highlights WHERE id = :id")
    suspend fun deleteHighlight(id: String)
}

@Dao
interface AiLocalDao {
    @Query("SELECT * FROM lesson_transcripts WHERE courseId = :course AND lessonRel = :lesson")
    suspend fun transcript(course: String, lesson: String): LessonTranscriptEntity?

    @Query("SELECT * FROM lesson_transcripts WHERE courseId = :course")
    suspend fun transcriptsOfCourse(course: String): List<LessonTranscriptEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putTranscript(t: LessonTranscriptEntity)

    @Query("SELECT * FROM lesson_reviews WHERE courseId = :course AND lessonRel = :lesson ORDER BY createdAt DESC LIMIT 1")
    suspend fun latestReview(course: String, lesson: String): LessonReviewEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putLessonReview(r: LessonReviewEntity)

    @Query("SELECT * FROM offline_files WHERE courseId = :course")
    fun offlineOfCourse(course: String): Flow<List<OfflineFileEntity>>

    @Query("SELECT * FROM offline_files WHERE courseId = :course AND relPath = :rel")
    suspend fun offlineFile(course: String, rel: String): OfflineFileEntity?

    @Query("SELECT * FROM offline_files")
    fun allOffline(): Flow<List<OfflineFileEntity>>

    @Query("SELECT * FROM offline_files")
    suspend fun allOfflineSnapshot(): List<OfflineFileEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putOffline(f: OfflineFileEntity)

    @Query("DELETE FROM offline_files WHERE courseId = :course AND relPath = :rel")
    suspend fun deleteOffline(course: String, rel: String)

    @Query("DELETE FROM offline_files")
    suspend fun clearAllOffline()
}

@Database(
    entities = [
        CourseEntity::class, ModuleEntity::class, LessonEntity::class, AssetEntity::class, ProgressEntity::class, NoteEntity::class,
        SyncLogEntity::class, SyncDeferredEntity::class, SyncCursorEntity::class, KvEntity::class,
        DeckEntity::class, CardEntity::class, ReviewEntity::class,
        StudySessionEntity::class,
        TaskEntity::class, StudyPlanEntity::class, PlanLessonEntity::class,
        QuestionBankEntity::class, QuestionEntity::class, AttemptEntity::class, AttemptAnswerEntity::class,
        NotebookEntity::class, NotebookPageEntity::class,
        MindMapEntity::class,
        PdfHighlightEntity::class,
        LessonTranscriptEntity::class, LessonReviewEntity::class, OfflineFileEntity::class,
    ],
    version = 3,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun library(): LibraryDao
    abstract fun study(): StudyDao
    abstract fun sync(): SyncDao
    abstract fun flash(): FlashDao
    abstract fun sessions(): SessionDao
    abstract fun planner(): PlannerDao
    abstract fun questions(): QuestionDao
    abstract fun notebooks(): NotebookDao
    abstract fun mindMaps(): MindMapDao
    abstract fun pdf(): PdfDao
    abstract fun aiLocal(): AiLocalDao
}

/** v1 → v2: capa personalizada do curso (M2). Só acrescenta uma coluna: dados existentes ficam intactos. */
val MIGRATION_1_2 = object : Migration(1, 2) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE courses ADD COLUMN coverPath TEXT")
    }
}

/**
 * v2 → v3: paridade completa com o desktop (P2–P11): opções completas de baralho, origem/base de cartas,
 * sessões de estudo, planner/planos, questões/simulados, cadernos, mapas mentais, grifos de PDF,
 * transcrições locais, revisões pós-aula e cache offline por curso.
 */
val MIGRATION_2_3 = object : Migration(2, 3) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE decks ADD COLUMN description TEXT NOT NULL DEFAULT ''")
        db.execSQL("ALTER TABLE decks ADD COLUMN courseId TEXT")
        db.execSQL("ALTER TABLE decks ADD COLUMN learningStepsMin TEXT NOT NULL DEFAULT '1,10'")
        db.execSQL("ALTER TABLE decks ADD COLUMN relearningStepsMin TEXT NOT NULL DEFAULT '10'")
        db.execSQL("ALTER TABLE decks ADD COLUMN maxIntervalDays INTEGER NOT NULL DEFAULT 36500")
        db.execSQL("ALTER TABLE decks ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0")

        db.execSQL("ALTER TABLE cards ADD COLUMN sourceCourseId TEXT")
        db.execSQL("ALTER TABLE cards ADD COLUMN sourceLessonRel TEXT")
        db.execSQL("ALTER TABLE cards ADD COLUMN sourceTimestampSec REAL")
        db.execSQL("ALTER TABLE cards ADD COLUMN schedBaseJson TEXT")
        db.execSQL("ALTER TABLE cards ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0")

        db.execSQL("ALTER TABLE reviews ADD COLUMN intervalAfter INTEGER NOT NULL DEFAULT 0")
        db.execSQL("ALTER TABLE reviews ADD COLUMN easeAfter REAL NOT NULL DEFAULT 2.5")
        db.execSQL("ALTER TABLE reviews ADD COLUMN stabilityAfter REAL")
        db.execSQL("ALTER TABLE reviews ADD COLUMN difficultyAfter REAL")
        db.execSQL("ALTER TABLE reviews ADD COLUMN durationMs INTEGER NOT NULL DEFAULT 0")

        db.execSQL("""CREATE TABLE IF NOT EXISTS study_sessions (
            id TEXT NOT NULL PRIMARY KEY, courseId TEXT, lessonRel TEXT,
            startedAt INTEGER NOT NULL, endedAt INTEGER NOT NULL, seconds INTEGER NOT NULL, source TEXT NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_study_sessions_startedAt ON study_sessions (startedAt)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS tasks (
            id TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL,
            dueDate TEXT, status TEXT NOT NULL, planId TEXT, courseId TEXT, reminderTime TEXT,
            createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_tasks_dueDate ON tasks (dueDate)")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_tasks_planId ON tasks (planId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS study_plans (
            id TEXT NOT NULL PRIMARY KEY, courseId TEXT NOT NULL, settingsJson TEXT NOT NULL,
            createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_study_plans_courseId ON study_plans (courseId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS plan_lessons (
            planId TEXT NOT NULL, taskId TEXT NOT NULL, courseId TEXT NOT NULL, lessonRel TEXT NOT NULL,
            position INTEGER NOT NULL, PRIMARY KEY(planId, courseId, lessonRel))""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_plan_lessons_taskId ON plan_lessons (taskId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS question_banks (
            id TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, courseId TEXT,
            createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("""CREATE TABLE IF NOT EXISTS questions (
            id TEXT NOT NULL PRIMARY KEY, bankId TEXT NOT NULL, type TEXT NOT NULL, statement TEXT NOT NULL,
            optionsJson TEXT NOT NULL, keyJson TEXT NOT NULL, explanation TEXT NOT NULL, topic TEXT NOT NULL,
            difficulty INTEGER NOT NULL, points REAL NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_questions_bankId ON questions (bankId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS attempts (
            id TEXT NOT NULL PRIMARY KEY, bankId TEXT NOT NULL, title TEXT NOT NULL, startedAt INTEGER NOT NULL,
            finishedAt INTEGER, timeLimitSec INTEGER, totalPoints REAL NOT NULL, earnedPoints REAL NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_attempts_bankId ON attempts (bankId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS attempt_answers (
            id TEXT NOT NULL PRIMARY KEY, attemptId TEXT NOT NULL, questionId TEXT NOT NULL,
            answerJson TEXT NOT NULL, correct INTEGER, points REAL NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_attempt_answers_attemptId ON attempt_answers (attemptId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS notebooks (
            id TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("""CREATE TABLE IF NOT EXISTS notebook_pages (
            id TEXT NOT NULL PRIMARY KEY, notebookId TEXT NOT NULL, title TEXT NOT NULL,
            contentMd TEXT NOT NULL, drawingJson TEXT NOT NULL, position INTEGER NOT NULL,
            createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_notebook_pages_notebookId ON notebook_pages (notebookId)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS mindmaps (
            id TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, dataJson TEXT NOT NULL,
            createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)""")

        db.execSQL("""CREATE TABLE IF NOT EXISTS pdf_highlights (
            id TEXT NOT NULL PRIMARY KEY, courseId TEXT NOT NULL, lessonRel TEXT NOT NULL, assetRel TEXT,
            page INTEGER NOT NULL, rectsJson TEXT NOT NULL, text TEXT NOT NULL, color TEXT NOT NULL,
            createdAt INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_pdf_highlights_courseId_lessonRel ON pdf_highlights (courseId, lessonRel)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS lesson_transcripts (
            courseId TEXT NOT NULL, lessonRel TEXT NOT NULL, text TEXT NOT NULL, updatedAt INTEGER NOT NULL,
            PRIMARY KEY(courseId, lessonRel))""")

        db.execSQL("""CREATE TABLE IF NOT EXISTS lesson_reviews (
            id TEXT NOT NULL PRIMARY KEY, courseId TEXT NOT NULL, lessonRel TEXT NOT NULL,
            questionsJson TEXT NOT NULL, answersJson TEXT NOT NULL, total INTEGER NOT NULL,
            correct INTEGER, createdAt INTEGER NOT NULL, finishedAt INTEGER)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS index_lesson_reviews_courseId_lessonRel ON lesson_reviews (courseId, lessonRel)")

        db.execSQL("""CREATE TABLE IF NOT EXISTS offline_files (
            courseId TEXT NOT NULL, relPath TEXT NOT NULL, fileId TEXT NOT NULL,
            localPath TEXT NOT NULL, bytes INTEGER NOT NULL, downloadedAt INTEGER NOT NULL,
            PRIMARY KEY(courseId, relPath))""")
    }
}
