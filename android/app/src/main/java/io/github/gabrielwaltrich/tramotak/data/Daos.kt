package io.github.gabrielwaltrich.tramotak.data

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

data class CourseCount(val courseId: String, val n: Int)

@Dao
interface LibraryDao {
    @Query("SELECT * FROM courses ORDER BY COALESCE(lastOpenedAt, addedAt) DESC")
    fun courses(): Flow<List<CourseEntity>>

    @Query("SELECT * FROM courses WHERE rootId = :id")
    suspend fun course(id: String): CourseEntity?

    @Query("SELECT * FROM modules WHERE courseId = :course ORDER BY position")
    suspend fun modules(course: String): List<ModuleEntity>

    @Query("SELECT * FROM lessons WHERE courseId = :course ORDER BY position")
    suspend fun lessons(course: String): List<LessonEntity>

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

    @Transaction
    suspend fun deleteCourse(id: String) {
        deleteProgress(id)
        deleteNotes(id)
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

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putProgress(progress: ProgressEntity)

    @Query("SELECT * FROM notes WHERE courseId = :course AND lessonRel = :rel ORDER BY timestampSec, createdAt")
    fun notesOfLesson(course: String, rel: String): Flow<List<NoteEntity>>

    @Query("SELECT * FROM notes ORDER BY updatedAt DESC")
    fun allNotes(): Flow<List<NoteEntity>>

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

    @Query("SELECT COUNT(*) FROM sync_log WHERE sent = 0")
    fun pendingCount(): Flow<Int>

    @Query("UPDATE sync_log SET sent = 1 WHERE e = :e AND k = :k AND hlc = :hlc")
    suspend fun markSent(e: String, k: String, hlc: String)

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

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putKv(entry: KvEntity)
}

@Dao
interface FlashDao {
    @Query("SELECT * FROM decks ORDER BY createdAt")
    fun decks(): Flow<List<DeckEntity>>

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

    @Query("SELECT * FROM cards WHERE deckId = :deck ORDER BY createdAt DESC")
    fun cardsOf(deck: String): Flow<List<CardEntity>>

    @Query("SELECT * FROM cards WHERE deckId = :deck")
    suspend fun cardsOfSnapshot(deck: String): List<CardEntity>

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

@Database(
    entities = [
        CourseEntity::class, ModuleEntity::class, LessonEntity::class, AssetEntity::class, ProgressEntity::class, NoteEntity::class,
        SyncLogEntity::class, SyncDeferredEntity::class, SyncCursorEntity::class, KvEntity::class,
        DeckEntity::class, CardEntity::class, ReviewEntity::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun library(): LibraryDao
    abstract fun study(): StudyDao
    abstract fun sync(): SyncDao
    abstract fun flash(): FlashDao
}

/** v1 → v2: capa personalizada do curso (issue M2). Só acrescenta uma coluna: dados existentes ficam intactos. */
val MIGRATION_1_2 = object : androidx.room.migration.Migration(1, 2) {
    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE courses ADD COLUMN coverPath TEXT")
    }
}
