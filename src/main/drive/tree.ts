import { classify } from '../scanner/files'
import { naturalCompare } from '../scanner/naturalSort'
import type { DirNode, FileEntry } from '../scanner/scan'
import type { ScanWarning } from '@shared/course'
import type { DriveClient, DriveFile } from './client'

export interface RemoteFileInfo {
  fileId: string
  size: number
  version: string
}

/** Pastas demais ou fundas demais tornam a leitura lenta; passa disso o app avisa e para. */
const MAX_FOLDERS = 800
const MAX_DEPTH = 6
const CONCURRENCY = 6

/**
 * Lê uma pasta do Drive e devolve a mesma árvore que o scanner monta a partir do disco, mais o id de cada arquivo
 * (por caminho relativo) para tocar depois.
 */
export async function readDriveTree(
  client: DriveClient,
  folderId: string,
  warnings: ScanWarning[]
): Promise<{ tree: DirNode; remote: Map<string, RemoteFileInfo> }> {
  const remote = new Map<string, RemoteFileInfo>()
  let folders = 0
  const queue: { node: DirNode; id: string; depth: number }[] = []
  const tree: DirNode = { name: '', rel: '', dirs: [], files: [] }
  queue.push({ node: tree, id: folderId, depth: 0 })

  const join = (parent: string, name: string) => (parent ? `${parent}/${name}` : name)

  const visit = async (item: { node: DirNode; id: string; depth: number }) => {
    let children: DriveFile[]
    try {
      children = await client.children(item.id)
    } catch (error) {
      if (item.depth === 0) throw error
      warnings.push({ code: 'unreadable', message: 'Pasta do Drive sem permissão de leitura', relPath: item.node.rel })
      return
    }
    // Duas entradas com o mesmo nome na mesma pasta (o Drive permite) não cabem num caminho único: fica a primeira.
    const seen = new Set<string>()
    for (const child of children) {
      if (seen.has(child.name)) continue
      seen.add(child.name)
      const rel = join(item.node.rel, child.name)
      if (child.isFolder) {
        if (child.name.startsWith('.')) continue
        if (item.depth + 1 > MAX_DEPTH || folders >= MAX_FOLDERS) {
          warnings.push({ code: 'unreadable', message: 'Pasta funda demais ou em excesso: parte do curso foi ignorada', relPath: rel })
          continue
        }
        folders++
        const node: DirNode = { name: child.name, rel, dirs: [], files: [] }
        item.node.dirs.push(node)
        queue.push({ node, id: child.id, depth: item.depth + 1 })
      } else {
        let cls = classify(child.name)
        if (cls === 'ignored') continue
        // No Drive não dá para espiar o começo do arquivo: um .ts grande é vídeo, não código.
        if (/\.ts$/i.test(child.name) && child.size >= 1024 * 1024) cls = 'video'
        const entry: FileEntry = { name: child.name, rel, cls, size: child.size, mtimeMs: child.modifiedMs }
        item.node.files.push(entry)
        remote.set(rel, { fileId: child.id, size: child.size, version: child.version })
      }
    }
  }

  // Varredura em largura com poucas listagens ao mesmo tempo (o Drive limita requisições por segundo).
  const running = new Set<Promise<void>>()
  while (queue.length > 0 || running.size > 0) {
    while (queue.length > 0 && running.size < CONCURRENCY) {
      const task: Promise<void> = visit(queue.shift()!).finally(() => running.delete(task))
      running.add(task)
    }
    if (running.size > 0) await Promise.race(running)
  }

  const sort = (n: DirNode) => {
    n.dirs.sort((a, b) => naturalCompare(a.name, b.name))
    n.files.sort((a, b) => naturalCompare(a.name, b.name))
    n.dirs.forEach(sort)
  }
  sort(tree)
  return { tree, remote }
}
