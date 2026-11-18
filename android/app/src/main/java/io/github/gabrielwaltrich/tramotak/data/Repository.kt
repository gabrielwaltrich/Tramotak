package io.github.gabrielwaltrich.tramotak.data

import io.github.gabrielwaltrich.tramotak.drive.DriveApi
import io.github.gabrielwaltrich.tramotak.drive.RemoteFileInfo
import io.github.gabrielwaltrich.tramotak.drive.readDriveTree
import io.github.gabrielwaltrich.tramotak.scanner.AssetKind
import io.github.gabrielwaltrich.tramotak.scanner.CourseScanner
import io.github.gabrielwaltrich.tramotak.scanner.Numbering
import io.github.gabrielwaltrich.tramotak.scanner.ScanResult
import io.github.gabrielwaltrich.tramotak.scanner.ScannedLesson
import io.github.gabrielwaltrich.tramotak.scanner.ScannedModule
import io.github.gabrielwaltrich.tramotak.scanner.Structure
import java.util.UUID
import kotlinx.coroutines.flow.Flow

const val DRIVE_ROOT_PREFIX = "gdrive:"

/** Biblioteca de cursos, progresso e anotações. Toda escrita que sincroniza passa por aqui (e vai para a fila de envio). */
class Repository(
    private val db: AppDatabase,
    private val recorder: SyncRecorder,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    private val library get() = db.library()
    private val study get() = db.study()

    val courses: Flow<List<CourseEntity>> get() = library.courses()
    fun lastWatched(): Flow<ProgressEntity?> = study.lastWatched()
    fun progressOf(course: String): Flow<List<ProgressEntity>> = study.progressOfCourse(course)
    fun notes(course: String, lessonRel: String): Flow<List<NoteEntity>> = study.notesOfLesson(course, lessonRel)
    fun allNotes(): Flow<List<NoteEntity>> = study.allNotes()
    suspend fun course(id: String) = library.course(id)
    suspend fun modules(course: String) = library.modules(course)
    suspend fun lessons(course: String) = library.lessons(course)
    suspend fun lesson(course: String, rel: String) = library.lesson(course, rel)
    suspend fun assets(course: String, rel: String) = library.assets(course, rel)
    suspend fun progress(course: String, rel: String) = study.progress(course, rel)

    /** Importa (ou relê) uma pasta do Drive como curso. Progresso e anotações do mesmo caminho continuam valendo. */
    suspend fun importFromDrive(api: DriveApi, folderId: String, structure: Structure = Structure.AUTO, numbering: Numbering = Numbering.DOT): String {
        val rootId = DRIVE_ROOT_PREFIX + folderId
        val title = library.course(rootId)?.title ?: api.folderName(folderId)
        val tree = readDriveTree(api, folderId)
        val scan = CourseScanner.scan(tree.tree, structure, numbering)
        if (scan.lessons.isEmpty() && scan.modules.isEmpty()) throw IllegalStateException("Nenhuma aula encontrada nesta pasta")
        store(rootId, title, structure, numbering, scan, tree.remote)
        return rootId
    }

    /** Grava o resultado de um scan. Separado da leitura do Drive para ser testável. */
    suspend fun store(rootId: String, title: String, structure: Structure, numbering: Numbering, scan: ScanResult, remote: Map<String, RemoteFileInfo>) {
        val existing = library.course(rootId)
        val course = CourseEntity(rootId, title, structure.name.lowercase(), numbering.name.lowercase(), existing?.addedAt ?: now(), existing?.lastOpenedAt)
        val lessons = mutableListOf<LessonEntity>()
        val assets = mutableListOf<AssetEntity>()
        // A duração das aulas já medidas sobrevive à releitura da pasta.
        val durations = library.lessons(rootId).mapNotNull { l -> l.durationSec?.let { l.relPath to it } }.toMap()
        var position = 0
        // Módulos precisam de id para as aulas apontarem para eles: o DAO insere e devolve.
        suspend fun addLesson(l: ScannedLesson, moduleId: Long?) {
            val file = remote[l.relPath] ?: return
            lessons += LessonEntity(rootId, l.relPath, moduleId, l.title, l.kind.name.lowercase(), position++, file.fileId, file.size, file.version, durations[l.relPath])
            for (a in l.assets) {
                val af = remote[a.relPath] ?: continue
                assets += AssetEntity(rootId, a.relPath, l.relPath, if (a.kind == AssetKind.SUBTITLE) "subtitle" else "attachment", a.lang, af.fileId, af.size)
            }
        }
        library.putCourse(course)
        library.clearAssets(rootId)
        library.clearLessons(rootId)
        library.clearModules(rootId)
        scan.lessons.forEach { addLesson(it, null) }
        var modulePosition = 0
        suspend fun addModule(m: ScannedModule, parent: Long?) {
            val id = library.putModule(ModuleEntity(courseId = rootId, parentId = parent, title = m.title, relPath = m.relPath, position = modulePosition++))
            m.lessons.forEach { addLesson(it, id) }
            m.children.forEach { addModule(it, id) }
        }
        scan.modules.forEach { addModule(it, null) }
        library.putLessons(lessons)
        library.putAssets(assets)
    }

    suspend fun deleteCourse(id: String) = library.deleteCourse(id)
    suspend fun touchCourse(id: String) = library.touch(id, now())
    suspend fun setDuration(course: String, rel: String, durationSec: Double) = library.setDuration(course, rel, durationSec)

    // ── Progresso (sincroniza) ──────────────────────────────────────────────

    suspend fun saveProgress(course: String, rel: String, positionSec: Double, durationSec: Double?) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(positionSec = positionSec, durationSec = durationSec ?: current.durationSec, lastWatchedAt = now()))
    }

    suspend fun setCompleted(course: String, rel: String, completed: Boolean) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(completedAt = if (completed) now() else null))
    }

    suspend fun setFavorite(course: String, rel: String, favorite: Boolean) {
        val current = study.progress(course, rel) ?: ProgressEntity(course, rel)
        save(current.copy(favorite = favorite))
    }

    private suspend fun save(p: ProgressEntity) {
        study.putProgress(p)
        recorder.put("lesson_progress", SyncJson.progressKey(p.courseId, p.lessonRel), SyncJson.progress(p))
    }

    // ── Anotações (sincronizam) ─────────────────────────────────────────────

    suspend fun addNote(course: String, lessonRel: String, timestampSec: Double?, body: String): NoteEntity {
        val t = now()
        val note = NoteEntity(UUID.randomUUID().toString().replace("-", ""), course, lessonRel, timestampSec, body.trim(), null, null, t, t)
        study.putNote(note)
        recorder.put("note", note.syncId, SyncJson.note(note))
        return note
    }

    suspend fun editNote(id: String, body: String) {
        val note = study.note(id) ?: return
        val updated = note.copy(body = body.trim(), updatedAt = now())
        study.putNote(updated)
        recorder.put("note", id, SyncJson.note(updated))
    }

    suspend fun deleteNote(id: String) {
        study.deleteNote(id)
        recorder.delete("note", id)
    }
}
