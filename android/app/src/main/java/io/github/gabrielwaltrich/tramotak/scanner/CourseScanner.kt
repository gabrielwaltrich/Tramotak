package io.github.gabrielwaltrich.tramotak.scanner

/** Árvore de pastas lida do Drive (ou de qualquer origem). Porta de `scanTree` em `src/main/scanner/scan.ts`. */
class FileEntry(val name: String, val rel: String, val cls: FileClass, val size: Long = 0, val mtimeMs: Long = 0)

class DirNode(val name: String, val rel: String, val dirs: MutableList<DirNode> = mutableListOf(), val files: MutableList<FileEntry> = mutableListOf())

enum class Structure { AUTO, FLAT, MODULES, SUBMODULES }

enum class LessonKind { VIDEO, TEXT, DOCUMENT }

enum class AssetKind { SUBTITLE, ATTACHMENT }

data class ScannedAsset(val kind: AssetKind, val relPath: String, val lang: String?)

data class ScannedLesson(
    val title: String,
    val relPath: String,
    val kind: LessonKind,
    val size: Long,
    val mtimeMs: Long,
    val assets: List<ScannedAsset>,
)

data class ScannedModule(val title: String, val relPath: String, val lessons: List<ScannedLesson>, val children: List<ScannedModule>)

data class ScanResult(val structure: Structure, val lessons: List<ScannedLesson>, val modules: List<ScannedModule>)

object CourseScanner {
    /** Profundidade máxima de módulos: módulo → submódulo. */
    private const val MAX_DEPTH = 2

    private fun isLessonFile(f: FileEntry) = f.cls == FileClass.VIDEO || f.cls == FileClass.TEXT || f.cls == FileClass.DOCUMENT

    /** Pasta-aula: sem subpastas e com exatamente um vídeo (o resto vira anexo). */
    private fun isLessonFolder(dir: DirNode) = dir.dirs.isEmpty() && dir.files.count { it.cls == FileClass.VIDEO } == 1

    /** No modo auto, filhos viram aulas quando há 2+ pastas e todas são pastas-aula. */
    private fun hasLessonFolderChildren(dir: DirNode) = dir.dirs.size >= 2 && dir.dirs.all(::isLessonFolder)

    private fun lessonFromFolder(dir: DirNode, numbering: Numbering): ScannedLesson {
        val video = dir.files.first { it.cls == FileClass.VIDEO }
        val videoBase = Files.baseName(video.name)
        val assets = mutableListOf<ScannedAsset>()
        for (f in dir.files) {
            if (f === video) continue
            if (f.cls == FileClass.SUBTITLE) {
                assets += ScannedAsset(AssetKind.SUBTITLE, f.rel, Subtitles.match(videoBase, f.name)?.lang)
            } else {
                assets += ScannedAsset(AssetKind.ATTACHMENT, f.rel, null)
            }
        }
        return ScannedLesson(Titles.clean(dir.name, numbering, false), video.rel, LessonKind.VIDEO, video.size, video.mtimeMs, assets)
    }

    private class Named(val name: String, val lesson: ScannedLesson)

    /** Aulas a partir dos arquivos de UMA pasta (legendas e anexos casam pelo nome-base). */
    private fun lessonsFromFiles(files: List<FileEntry>, numbering: Numbering): List<Named> {
        val videos = files.filter { it.cls == FileClass.VIDEO }
        val videoBases = linkedMapOf<String, FileEntry>()
        for (v in videos) videoBases[Files.baseName(v.name)] = v // nome-base repetido: o último vence, como no desktop
        val assetsByVideo = HashMap<FileEntry, MutableList<ScannedAsset>>()
        for (v in videos) assetsByVideo[v] = mutableListOf()
        val out = mutableListOf<Named>()

        for (f in files) {
            if (f.cls == FileClass.SUBTITLE) {
                for ((base, video) in videoBases) {
                    val m = Subtitles.match(base, f.name)
                    if (m != null) {
                        assetsByVideo.getValue(video) += ScannedAsset(AssetKind.SUBTITLE, f.rel, m.lang)
                        break
                    }
                }
                continue // legenda sem vídeo correspondente é descartada
            }
            if (f.cls == FileClass.DOCUMENT || f.cls == FileClass.TEXT) {
                val owner = videoBases[Files.baseName(f.name)]
                if (owner != null) {
                    assetsByVideo.getValue(owner) += ScannedAsset(AssetKind.ATTACHMENT, f.rel, null)
                    continue
                }
            }
            if (!isLessonFile(f)) continue
            val kind = when (f.cls) {
                FileClass.VIDEO -> LessonKind.VIDEO
                FileClass.TEXT -> LessonKind.TEXT
                else -> LessonKind.DOCUMENT
            }
            out += Named(f.name, ScannedLesson(Titles.clean(f.name, numbering), f.rel, kind, f.size, f.mtimeMs, emptyList()))
        }
        return out.map { item ->
            val video = videos.firstOrNull { it.rel == item.lesson.relPath }
            if (video != null) Named(item.name, item.lesson.copy(assets = assetsByVideo.getValue(video))) else item
        }
    }

    /** Aulas que pertencem diretamente a `dir`: arquivos soltos + pastas-aula colapsadas. */
    private fun ownLessons(dir: DirNode, numbering: Numbering, collapse: Boolean): List<ScannedLesson> {
        val items = lessonsFromFiles(dir.files, numbering).toMutableList()
        if (collapse && hasLessonFolderChildren(dir)) {
            for (child in dir.dirs) items += Named(child.name, lessonFromFolder(child, numbering))
        }
        return items.sortedWith { a, b -> NaturalSort.compare(a.name, b.name) }.map { it.lesson }
    }

    /** Todas as aulas de uma subárvore (usado ao achatar). */
    private fun flatten(dir: DirNode, numbering: Numbering, collapse: Boolean): List<ScannedLesson> {
        val own = ownLessons(dir, numbering, collapse)
        val nested = if (collapse && hasLessonFolderChildren(dir)) emptyList() else dir.dirs.flatMap { flatten(it, numbering, collapse) }
        return own + nested
    }

    private fun hasLessons(dir: DirNode): Boolean = dir.files.any(::isLessonFile) || dir.dirs.any(::hasLessons)

    /** Nível mais profundo (raiz = 0) onde aparecem aulas, considerando pastas-aula. */
    private fun deepestLessonLevel(dir: DirNode, level: Int): Int {
        var deepest = if (dir.files.any(::isLessonFile) || hasLessonFolderChildren(dir)) level else -1
        if (!hasLessonFolderChildren(dir)) {
            for (child in dir.dirs) deepest = maxOf(deepest, deepestLessonLevel(child, level + 1))
        }
        return deepest
    }

    private fun buildModule(dir: DirNode, level: Int, maxDepth: Int, numbering: Numbering, collapse: Boolean): ScannedModule {
        val lessons = ownLessons(dir, numbering, collapse).toMutableList()
        val children = mutableListOf<ScannedModule>()
        if (!(collapse && hasLessonFolderChildren(dir))) {
            for (child in dir.dirs) {
                if (!hasLessons(child)) continue
                if (level < maxDepth) children += buildModule(child, level + 1, maxDepth, numbering, collapse)
                else lessons += flatten(child, numbering, collapse)
            }
        }
        return ScannedModule(Titles.clean(dir.name, numbering, false), dir.rel, lessons, children)
    }

    /** Monta módulos e aulas. As listas de `tree` já vêm em ordem natural (ver `sortTree`). */
    fun scan(tree: DirNode, structure: Structure, numbering: Numbering): ScanResult {
        val collapse = structure == Structure.AUTO
        val maxDepth = when (structure) {
            Structure.FLAT -> 0
            Structure.MODULES -> 1
            Structure.SUBMODULES -> 2
            Structure.AUTO -> deepestLessonLevel(tree, 0).coerceIn(0, MAX_DEPTH)
        }
        val root = buildModule(tree, 0, maxDepth, numbering, collapse)
        val applied = when (maxDepth) {
            0 -> Structure.FLAT
            1 -> Structure.MODULES
            else -> Structure.SUBMODULES
        }
        return ScanResult(applied, root.lessons, root.children)
    }

    fun sortTree(node: DirNode) {
        node.dirs.sortWith { a, b -> NaturalSort.compare(a.name, b.name) }
        node.files.sortWith { a, b -> NaturalSort.compare(a.name, b.name) }
        node.dirs.forEach(::sortTree)
    }
}
