package io.github.gabrielwaltrich.tramotak.drive

import io.github.gabrielwaltrich.tramotak.scanner.CourseScanner
import io.github.gabrielwaltrich.tramotak.scanner.DirNode
import io.github.gabrielwaltrich.tramotak.scanner.FileClass
import io.github.gabrielwaltrich.tramotak.scanner.FileEntry
import io.github.gabrielwaltrich.tramotak.scanner.Files
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

data class RemoteFileInfo(val fileId: String, val size: Long, val version: String)

class DriveTree(val tree: DirNode, val remote: Map<String, RemoteFileInfo>, val skipped: Int)

/** Pastas demais ou fundas demais tornam a leitura lenta; passa disso o app ignora o resto (mesmos limites do desktop). */
private const val MAX_FOLDERS = 800
private const val MAX_DEPTH = 6
private const val CONCURRENCY = 6

/**
 * Lê uma pasta do Drive e devolve a mesma árvore que o scanner usa no desktop, mais o id de cada arquivo por caminho
 * relativo (para tocar depois). Porta de `src/main/drive/tree.ts`.
 */
suspend fun readDriveTree(source: DriveSource, rootId: String): DriveTree = coroutineScope {
    val remote = java.util.concurrent.ConcurrentHashMap<String, RemoteFileInfo>()
    val root = DirNode("", "")
    val gate = Semaphore(CONCURRENCY)
    var folders = 0
    var skipped = 0

    suspend fun visit(node: DirNode, id: String, depth: Int) {
        val children = gate.withPermit { source.children(id) }
        val seen = HashSet<String>() // o Drive permite nomes repetidos; um caminho só comporta o primeiro
        val subfolders = mutableListOf<Pair<DirNode, String>>()
        for (child in children) {
            if (!seen.add(child.name)) continue
            val rel = if (node.rel.isEmpty()) child.name else "${node.rel}/${child.name}"
            if (child.isFolder) {
                if (child.name.startsWith(".")) continue
                if (depth + 1 > MAX_DEPTH || folders >= MAX_FOLDERS) {
                    skipped++
                    continue
                }
                folders++
                val dir = DirNode(child.name, rel)
                node.dirs += dir
                subfolders += dir to child.id
            } else {
                val cls = Files.classify(child.name)
                if (cls == FileClass.IGNORED) continue
                node.files += FileEntry(child.name, rel, cls, child.size, child.modifiedMs)
                remote[rel] = RemoteFileInfo(child.id, child.size, child.version)
            }
        }
        subfolders.map { (dir, childId) -> async { visit(dir, childId, depth + 1) } }.forEach { it.await() }
    }

    visit(root, rootId, 0)
    CourseScanner.sortTree(root)
    DriveTree(root, remote, skipped)
}
