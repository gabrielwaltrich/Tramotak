import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import type { ImportRequest, Numbering, PreviewResponse, ScanResult, Structure } from '@shared/course'
import { IPC } from '@shared/ipc'
import { transaction, type Database } from '../db/database'
import {
  deleteCourse,
  findCourseByRoot,
  getCourseDetail,
  getCourseRow,
  insertScannedCourse,
  setCourseFavorite, setCourseOrder, listCourseSummaries,
  revalidateCourse,
  reorganizeCourse,
  setTitleRules,
  updateCourse,
  setCourseCover
} from '../db/courses'
import { scanCourse, scanTree } from '../scanner/scan'
import { driveFolderId, isDriveRoot } from '@shared/drive'
import type { ScanWarning } from '@shared/course'
import { saveRemoteFiles } from '../db/remote'
import { retryDeferred } from '../sync/apply'
import { getDriveClient } from '../drive/files'
import { readDriveTree, type RemoteFileInfo } from '../drive/tree'

const STRUCTURES: Structure[] = ['auto', 'flat', 'modules', 'submodules']
const NUMBERINGS: Numbering[] = ['dot', 'dash', 'none']

async function assertDirectory(path: string): Promise<string> {
  if (typeof path !== 'string' || !path) throw new Error('Escolha uma pasta')
  const abs = resolve(path)
  const info = await stat(abs).catch(() => null)
  if (!info?.isDirectory()) throw new Error('Pasta não encontrada')
  return abs
}

function assertOptions(structure: Structure, numbering: Numbering) {
  if (!STRUCTURES.includes(structure) || !NUMBERINGS.includes(numbering)) throw new Error('Opções de importação inválidas')
}

interface Scanned {
  root: string
  name: string
  scan: ScanResult
  /** Só para cursos do Drive: id de cada arquivo por caminho relativo. */
  remote?: Map<string, RemoteFileInfo>
}

/** Lê uma pasta do computador ou do Google Drive (`gdrive:<id>`) com o mesmo scanner. */
async function scanSource(path: string, options: { structure: Structure; numbering: Numbering }): Promise<Scanned> {
  if (typeof path === 'string' && isDriveRoot(path)) {
    const client = getDriveClient()
    const id = driveFolderId(path)
    if (!/^[\w-]{5,200}$/.test(id)) throw new Error('Pasta do Drive inválida')
    const name = await client.folderName(id)
    const warnings: ScanWarning[] = []
    const { tree, remote } = await readDriveTree(client, id, warnings)
    return { root: path, name, scan: scanTree(tree, '', options, warnings), remote }
  }
  const root = await assertDirectory(path)
  return { root, name: basename(root), scan: await scanCourse(root, options) }
}

/** Caminhos relativos de todas as aulas de um scan. */
function scannedPaths(scan: ScanResult): string[] {
  const out = scan.lessons.map((l) => l.relPath)
  const walk = (mods: ScanResult['modules']) => {
    for (const m of mods) {
      out.push(...m.lessons.map((l) => l.relPath))
      walk(m.children)
    }
  }
  walk(scan.modules)
  return out
}

function assertId(id: unknown): number {
  if (!Number.isInteger(id)) throw new Error('Identificador inválido')
  return id as number
}

/** `onScanned`: curso importado ou com arquivos relidos (para medir as durações que faltam). */
export function registerCourseIpc(db: Database, onScanned: (courseId: number) => void = () => {}): void {
  ipcMain.handle(IPC.pickFolder, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = { title: 'Escolha a pasta do curso', properties: ['openDirectory' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle(
    IPC.preview,
    async (_e, input: { path: string; structure: Structure; numbering: Numbering }): Promise<PreviewResponse> => {
      assertOptions(input.structure, input.numbering)
      const { root, name, scan } = await scanSource(input.path, input)
      return { scan, suggestedTitle: name, existingCourseId: findCourseByRoot(db, root) }
    }
  )

  ipcMain.handle(IPC.coursesImport, async (_e, input: ImportRequest) => {
    assertOptions(input.structure, input.numbering)
    const { root, name, scan, remote } = await scanSource(input.path, input)
    const title = input.title?.trim() || name
    if (findCourseByRoot(db, root) !== null) throw new Error('Esta pasta já foi importada')
    if (scan.stats.lessons === 0) throw new Error('Nenhuma aula encontrada nesta pasta')
    const courseId = insertScannedCourse(db, { title, rootPath: root, numbering: input.numbering, scanStructure: input.structure }, scan)
    if (remote) {
      saveRemoteFiles(db, courseId, remote)
      retryDeferred(db) // anotações e progresso que já chegaram de outro dispositivo para este curso
    }
    onScanned(courseId)
    return courseId
  })

  ipcMain.handle(IPC.coursesList, () => listCourseSummaries(db))
  ipcMain.handle(IPC.coursesSetFavorite, (_e, id: unknown, value: unknown) => setCourseFavorite(db, assertId(id), value))
  ipcMain.handle(IPC.coursesSetOrder, (_e, order: unknown) => setCourseOrder(db, order))
  ipcMain.handle(IPC.coursesSetTitleRules, (_e, id: number, rules: unknown) => setTitleRules(db, assertId(id), rules))
  ipcMain.handle(IPC.coursesGet, (_e, id: number) => getCourseDetail(db, assertId(id)))

  ipcMain.handle(IPC.coursesUpdate, (_e, id: number, patch: { title: string; description: string }) =>
    updateCourse(db, assertId(id), { title: String(patch?.title ?? ''), description: String(patch?.description ?? '') })
  )

  ipcMain.handle(IPC.coursesDelete, (_e, id: number) => deleteCourse(db, assertId(id)))

  ipcMain.handle(IPC.coursesRevalidate, async (_e, id: number, wanted?: Structure) => {
    const course = getCourseRow(db, assertId(id))
    // Com uma estrutura nova, é o "Organizar pastas": mesma releitura, outra forma de montar os módulos.
    if (wanted !== undefined) assertOptions(wanted, course.numbering)
    const structure = wanted ?? course.scanStructure
    const save = (scan: ScanResult) =>
      wanted === undefined ? revalidateCourse(db, course.id, scan) : reorganizeCourse(db, course.id, wanted, scan, new Set(scannedPaths(scan)))
    if (isDriveRoot(course.rootPath)) {
      const { scan, remote } = await scanSource(course.rootPath, { structure, numbering: course.numbering })
      const result = transaction(db, () => save(scan))
      if (remote) saveRemoteFiles(db, course.id, remote)
      retryDeferred(db)
      return result
    }
    const root = await assertDirectory(course.rootPath).catch(() => {
      throw new Error('A pasta do curso não existe mais neste caminho. Se ela mudou de lugar, use “Trocar pasta…” no menu do curso.')
    })
    const scan = await scanCourse(root, { structure, numbering: course.numbering })
    const result = save(scan)
    onScanned(course.id)
    return result
  })

  /** Capa personalizada: reduz para no máximo 640 px de largura e guarda no banco (vai junto no backup). */
  ipcMain.handle(IPC.coursesPickCover, async (event, id: number) => {
    const courseId = assertId(id)
    getCourseRow(db, courseId)
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Escolha a imagem da capa',
      properties: ['openFile' as const],
      filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || !picked.filePaths[0]) return false
    const info = await stat(picked.filePaths[0])
    if (info.size > 30 * 1024 * 1024) throw new Error('A imagem é grande demais (máximo de 30 MB)')
    let image = nativeImage.createFromPath(picked.filePaths[0])
    if (image.isEmpty()) throw new Error('Não foi possível ler esta imagem')
    const { width } = image.getSize()
    if (width > 640) image = image.resize({ width: 640, quality: 'best' })
    setCourseCover(db, courseId, image.toJPEG(85))
    return true
  })

  ipcMain.handle(IPC.coursesRemoveCover, (_e, id: number) => setCourseCover(db, assertId(id), null))

  /** Nova pasta para o curso: casa as aulas pelo caminho relativo, mantendo progresso e anotações. */
  ipcMain.handle(IPC.coursesRelocate, async (event, id: number) => {
    const course = getCourseRow(db, assertId(id))
    if (isDriveRoot(course.rootPath)) throw new Error('Cursos do Google Drive não têm pasta para trocar. Use “Revalidar pasta” para buscar mudanças.')
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = { title: `Nova pasta de “${course.title}”`, properties: ['openDirectory' as const] }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || !picked.filePaths[0]) return null
    const root = await assertDirectory(picked.filePaths[0])
    const other = findCourseByRoot(db, root)
    if (other !== null && other !== course.id) throw new Error('Esta pasta já pertence a outro curso')
    const scan = await scanCourse(root, { structure: course.scanStructure, numbering: course.numbering })
    if (scan.stats.lessons === 0) throw new Error('Nenhuma aula encontrada nesta pasta')
    // Pasta errada apagaria as aulas que não batem (com anotações e progresso): exige que a maioria corresponda.
    const existing = (db.prepare('SELECT rel_path AS p FROM lessons WHERE course_id = ?').all(course.id) as { p: string }[]).map((r) => r.p)
    const found = new Set(scannedPaths(scan))
    const matching = existing.filter((p) => found.has(p)).length
    if (existing.length > 0 && matching < existing.length / 2) {
      throw new Error(
        `Só ${matching} de ${existing.length} aulas do curso foram encontradas nesta pasta. Confira se é a pasta certa (se for outro curso, importe como novo).`
      )
    }
    return transaction(db, () => {
      db.prepare('UPDATE courses SET root_path = ? WHERE id = ?').run(root, course.id)
      const result = revalidateCourse(db, course.id, scan)
      onScanned(course.id)
      const kept = (db.prepare('SELECT COUNT(*) AS n FROM lessons WHERE course_id = ?').get(course.id) as { n: number }).n - result.added
      return { ...result, kept }
    })
  })
}
