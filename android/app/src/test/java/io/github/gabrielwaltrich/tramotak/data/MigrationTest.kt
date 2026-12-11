package io.github.gabrielwaltrich.tramotak.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class MigrationTest {
    private val ctx: Context get() = ApplicationProvider.getApplicationContext()

    @Test fun `migracao 1 para 2 mantem os cursos e acrescenta a capa`() {
        val db = SQLiteDatabase.create(null)
        db.execSQL("CREATE TABLE courses (rootId TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, structure TEXT NOT NULL, numbering TEXT NOT NULL, addedAt INTEGER NOT NULL, lastOpenedAt INTEGER)")
        db.execSQL("INSERT INTO courses VALUES ('gdrive:abc', 'Curso', 'auto', 'dot', 10, NULL)")
        val helper = FrameworkSQLiteOpenHelperFactory().create(
            androidx.sqlite.db.SupportSQLiteOpenHelper.Configuration.builder(ctx).name(null)
                .callback(object : androidx.sqlite.db.SupportSQLiteOpenHelper.Callback(1) {
                    override fun onCreate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE courses (rootId TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, structure TEXT NOT NULL, numbering TEXT NOT NULL, addedAt INTEGER NOT NULL, lastOpenedAt INTEGER)")
                        db.execSQL("INSERT INTO courses VALUES ('gdrive:abc', 'Curso', 'auto', 'dot', 10, NULL)")
                    }
                    override fun onUpgrade(db: androidx.sqlite.db.SupportSQLiteDatabase, o: Int, n: Int) {}
                }).build(),
        )
        val sdb = helper.writableDatabase
        MIGRATION_1_2.migrate(sdb)
        sdb.query("SELECT title, coverPath FROM courses").use { c ->
            c.moveToFirst()
            assertEquals("Curso", c.getString(0))
            assertNull(c.getString(1))
        }
        helper.close(); db.close()
    }

    @Test fun `capa fica so no aparelho e nao entra no log de sincronizacao`() = runBlocking {
        val db = Room.inMemoryDatabaseBuilder(ctx, AppDatabase::class.java).allowMainThreadQueries().build()
        val repo = Repository(db, SyncRecorder(db.sync(), io.github.gabrielwaltrich.tramotak.sync.HlcClock("aaaa")))
        db.library().putCourse(CourseEntity("gdrive:x", "X", "auto", "dot", 1))
        assertNull(repo.setCover("gdrive:x", "/data/x.jpg"))
        assertEquals("/data/x.jpg", repo.course("gdrive:x")!!.coverPath)
        assertEquals("/data/x.jpg", repo.setCover("gdrive:x", null))
        assertEquals(0, db.sync().pending(10).size)
        db.close()
    }
}
