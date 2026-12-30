import type {
  CourseDetail,
  CourseLesson,
  CourseModuleNode,
  CourseSummary,
  LessonKind,
  Numbering,
  RevalidateResult,
  ScannedLesson,
  ScannedModule,
  ScanResult,
  Structure
} from '@shared/course'
import { extname } from 'node:path'
import { applyTitleRules, normalizeTitleRules, OFF_RULES, type TitleRules } from '@shared/titleRules'
import { cleanTitle } from '../scanner/titles'
import { parkSyncRows } from '../sync/park'
import { withoutSyncLog } from '../sync/state'
import { transaction, type Database } from './database'
import { getInternal, setInternal } from './settings'

export interface NewCourse {
  title: string
  rootPath: string
  numbering: Numbering
  /** Estrutura escolhida pelo usuário (pode ser 'auto'); reaproveitada ao revalidar. */
  scanStructure: Structure
}

export interface CourseRow {
  id: number
  title: string
  description: string
  rootPath: string
  structure: Exclude<Structure, 'auto'>
  scanStructure: Structure
  numbering: Numbering
  createdAt: number
  lastOpenedAt: number | null
  titleRules: string | null
  coverVersion: number | null
}

interface LessonRow {
  id: number
  moduleId: number | null
  title: string
  relPath: string
  kind: LessonKind
  durationSec: number | null
  completed: number
}

interface ModuleRow {
  id: number
  parentId: number | null
  title: string
}

type CourseTree = { lessons: CourseLesson[]; modules: CourseModuleNode[] }

const COURSE_COLUMNS = `id, title, description, root_path AS rootPath, structure,
  scan_structure AS scanStructure, numbering, created_at AS createdAt, last_opened_at AS lastOpenedAt, title_rules AS titleRules,
  CASE WHEN cover_image IS NULL THEN NULL ELSE updated_at END AS coverVersion`

function prepareWriters(db: Database) {
  const insertAsset = db.prepare('INSERT INTO lesson_assets (lesson_id, kind, rel_path, lang) VALUES (?, ?, ?, ?)')
  return {
    insertModule: db.prepare(
      'INSERT INTO modules (course_id, parent_id, title, rel_path, position) VALUES (?, ?, ?, ?, ?)'
    ),
    insertLesson: db.prepare(
      `INSERT INTO lessons (course_id, module_id, title, rel_path, kind, position, file_size, mtime_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ),
    deleteAssets: db.prepare('DELETE FROM lesson_assets WHERE lesson_id = ?'),
    insertAssets(lessonId: number | bigint, lesson: ScannedLesson) {
      for (const a of lesson.assets) insertAsset.run(lessonId, a.kind, a.relPath, a.lang)
    }
  }
}

/** Grava curso + módulos + aulas + anexos de um scan, tudo ou nada. Devolve o id do curso. */
export function insertScannedCourse(db: Database, course: NewCourse, scan: ScanResult): number {
  const w = prepareWriters(db)

  return transaction(db, () => {
    const courseId = Number(
      db
        .prepare('INSERT INTO courses (title, root_path, structure, numbering, scan_structure) VALUES (?, ?, ?, ?, ?)')
        .run(course.title, course.rootPath, scan.structure, course.numbering, course.scanStructure).lastInsertRowid
    )

    const saveLessons = (lessons: ScannedLesson[], moduleId: number | null) => {
      lessons.forEach((l, position) => {
        const lessonId = w.insertLesson.run(
          courseId, moduleId, l.title, l.relPath, l.kind, position, l.size, l.mtimeMs
        ).lastInsertRowid
        w.insertAssets(lessonId, l)
      })
    }
    const saveModules = (modules: ScannedModule[], parentId: number | null) => {
      modules.forEach((m, position) => {
        const moduleId = Number(w.insertModule.run(courseId, parentId, m.title, m.relPath, position).lastInsertRowid)
        saveLessons(m.lessons, moduleId)
        saveModules(m.children, moduleId)
      })
    }

    saveLessons(scan.lessons, null)
    saveModules(scan.modules, null)
    return courseId
  })
}

export function getCourseRow(db: Database, courseId: number): CourseRow {
  const row = db.prepare(`SELECT ${COURSE_COLUMNS} FROM courses WHERE id = ?`).get(courseId) as unknown as
    | CourseRow
    | undefined
  if (!row) throw new Error('Curso não encontrado')
  return row
}

export function findCourseByRoot(db: Database, rootPath: string): number | null {
  const row = db.prepare('SELECT id FROM courses WHERE root_path = ?').get(rootPath) as { id: number } | undefined
  return row?.id ?? null
}

function loadTree(db: Database, courseId: number): CourseTree {
  const modules = db
    .prepare('SELECT id, parent_id AS parentId, title FROM modules WHERE course_id = ? ORDER BY position')
    .all(courseId) as unknown as ModuleRow[]
  const lessons = db
    .prepare(
      `SELECT l.id, l.module_id AS moduleId, l.title, l.rel_path AS relPath, l.kind,
              l.duration_sec AS durationSec, (p.completed_at IS NOT NULL) AS completed
         FROM lessons l LEFT JOIN lesson_progress p ON p.lesson_id = l.id
        WHERE l.course_id = ? ORDER BY l.position`
    )
    .all(courseId) as unknown as LessonRow[]

  const nodes = new Map<number, CourseModuleNode>(
    modules.map((m) => [m.id, { id: m.id, title: m.title, lessons: [], children: [] }])
  )
  const rootLessons: CourseLesson[] = []
  for (const { moduleId, completed, ...rest } of lessons) {
    const lesson: CourseLesson = { ...rest, completed: Boolean(completed) }
    if (moduleId === null) rootLessons.push(lesson)
    else nodes.get(moduleId)!.lessons.push(lesson)
  }
  const rootModules: CourseModuleNode[] = []
  for (const m of modules) {
    const node = nodes.get(m.id)!
    if (m.parentId === null) rootModules.push(node)
    else nodes.get(m.parentId)!.children.push(node)
  }
  return { lessons: rootLessons, modules: rootModules }
}

/** Aulas na ordem de estudo: as da raiz, depois cada módulo em profundidade. */
export function orderedLessons(tree: CourseTree): CourseLesson[] {
  const out = [...tree.lessons]
  const walk = (mods: CourseModuleNode[]) => {
    for (const m of mods) {
      out.push(...m.lessons)
      walk(m.children)
    }
  }
  walk(tree.modules)
  return out
}

function summarize(db: Database, row: CourseRow, tree: CourseTree): CourseSummary {
  const all = orderedLessons(tree)
  const lastWatched = db
    .prepare(
      `SELECT l.id FROM lessons l JOIN lesson_progress p ON p.lesson_id = l.id
        WHERE l.course_id = ? AND p.last_watched_at IS NOT NULL
        ORDER BY p.last_watched_at DESC LIMIT 1`
    )
    .get(row.id) as { id: number } | undefined

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    rootPath: row.rootPath,
    lessonCount: all.length,
    completedCount: all.filter((l) => l.completed).length,
    durationSec: all.reduce((sum, l) => sum + (l.durationSec ?? 0), 0),
    createdAt: row.createdAt,
    lastOpenedAt: row.lastOpenedAt,
    resumeLessonId: lastWatched?.id ?? all[0]?.id ?? null,
    coverVersion: row.coverVersion,
    favorite: ids(db, FAVORITES).includes(row.id),
    position: positionOf(ids(db, ORDER), row.id)
  }
}

// Favoritos e a ordem escolhida ficam nas preferências internas: ids de cursos apagados são só ignorados.
const FAVORITES = 'favoriteCourses'
const ORDER = 'courseOrder'
const ids = (db: Database, key: string): number[] => {
  const value = getInternal(db, key)
  return Array.isArray(value) ? value.filter((v): v is number => Number.isInteger(v)) : []
}
const positionOf = (order: number[], id: number) => (order.includes(id) ? order.indexOf(id) : null)

export function setCourseFavorite(db: Database, courseId: number, value: unknown): void {
  getCourseRow(db, courseId)
  const others = ids(db, FAVORITES).filter((id) => id !== courseId)
  setInternal(db, FAVORITES, value === true ? [...others, courseId] : others)
}

export function setCourseOrder(db: Database, order: unknown): void {
  if (!Array.isArray(order) || !order.every((v) => Number.isInteger(v))) throw new Error('Ordem inválida')
  setInternal(db, ORDER, [...new Set(order as number[])])
}

export function listCourseSummaries(db: Database): CourseSummary[] {
  const rows = db
    .prepare(`SELECT ${COURSE_COLUMNS} FROM courses ORDER BY COALESCE(last_opened_at, created_at) DESC, id DESC`)
    .all() as unknown as CourseRow[]
  return rows.map((row) => summarize(db, row, loadTree(db, row.id)))
}

export function getCourseDetail(db: Database, courseId: number): CourseDetail {
  const row = getCourseRow(db, courseId)
  const tree = loadTree(db, courseId)
  return { ...summarize(db, row, tree), structure: row.structure, titleRules: readRules(row.titleRules), ...tree }
}

function readRules(json: string | null): TitleRules {
  if (!json) return OFF_RULES
  try {
    return normalizeTitleRules(JSON.parse(json))
  } catch {
    return OFF_RULES
  }
}

/**
 * Recalcula os títulos de aulas (e, se pedido, módulos) a partir dos nomes dos arquivos e das regras do curso.
 * Sem regras ligadas, volta ao título padrão (só o prefixo numérico do import). Devolve quantos mudaram.
 */
export function retitleCourse(db: Database, courseId: number): number {
  const course = getCourseRow(db, courseId)
  const rules = readRules(course.titleRules)
  const lastSegment = (rel: string) => rel.split('/').pop() ?? rel
  const fileTitle = (rel: string) => {
    const name = lastSegment(rel)
    return rules.enabled ? applyTitleRules(name.slice(0, name.length - extname(name).length), rules) : cleanTitle(name, course.numbering)
  }
  const dirTitle = (rel: string) => {
    const name = lastSegment(rel)
    return rules.enabled && rules.applyToModules ? applyTitleRules(name, rules) : cleanTitle(name, course.numbering, false)
  }
  let changed = 0
  transaction(db, () => {
    const lessons = db.prepare('SELECT id, rel_path AS relPath, title FROM lessons WHERE course_id = ?').all(courseId) as { id: number; relPath: string; title: string }[]
    const setLesson = db.prepare('UPDATE lessons SET title = ? WHERE id = ?')
    for (const l of lessons) {
      const title = fileTitle(l.relPath)
      if (title !== l.title) {
        setLesson.run(title, l.id)
        changed++
      }
    }
    const modules = db.prepare('SELECT id, rel_path AS relPath, title FROM modules WHERE course_id = ?').all(courseId) as { id: number; relPath: string; title: string }[]
    const setModule = db.prepare('UPDATE modules SET title = ? WHERE id = ?')
    for (const m of modules) {
      const title = dirTitle(m.relPath)
      if (title !== m.title) {
        setModule.run(title, m.id)
        changed++
      }
    }
  })
  return changed
}

/** Guarda as regras de nomes do curso e já recalcula os títulos. */
export function setTitleRules(db: Database, courseId: number, input: unknown): number {
  getCourseRow(db, courseId)
  const rules = normalizeTitleRules(input)
  db.prepare('UPDATE courses SET title_rules = ?, updated_at = unixepoch() WHERE id = ?').run(JSON.stringify(rules), courseId)
  return retitleCourse(db, courseId)
}

export function updateCourse(db: Database, courseId: number, patch: { title: string; description: string }): void {
  const title = patch.title.trim()
  if (!title) throw new Error('O título não pode ficar vazio')
  const { changes } = db
    .prepare('UPDATE courses SET title = ?, description = ?, updated_at = unixepoch() WHERE id = ?')
    .run(title, patch.description.trim(), courseId)
  if (!changes) throw new Error('Curso não encontrado')
}

/** Capa personalizada (JPEG/PNG já reduzido); `null` volta para a capa gerada. */
export function setCourseCover(db: Database, courseId: number, image: Uint8Array | null): void {
  const { changes } = db.prepare('UPDATE courses SET cover_image = ?, updated_at = unixepoch() WHERE id = ?').run(image, courseId)
  if (!changes) throw new Error('Curso não encontrado')
}

export function getCourseCover(db: Database, courseId: number): Uint8Array | null {
  const row = db.prepare('SELECT cover_image AS image FROM courses WHERE id = ?').get(courseId) as { image: Uint8Array | null } | undefined
  return row?.image ?? null
}

/**
 * Tira o curso da biblioteca deste aparelho. Não é uma exclusão para os outros dispositivos: as anotações e o progresso
 * ficam guardados para quando o curso voltar, e nenhuma exclusão vai para o log de sincronização (docs/SYNC.md §6).
 */
export function deleteCourse(db: Database, courseId: number): void {
  const course = db.prepare('SELECT root_path AS root FROM courses WHERE id = ?').get(courseId) as { root: string } | undefined
  transaction(db, () => {
    if (course) parkSyncRows(db, course.root)
    withoutSyncLog(db, () => db.prepare('DELETE FROM courses WHERE id = ?').run(courseId))
  })
}

/**
 * Aplica um novo scan sobre um curso existente casando aulas e módulos pelo caminho relativo.
 * Aulas que continuam existindo mantêm id, progresso e anotações.
 */
/**
 * Troca a forma de montar os módulos de um curso já importado. As aulas são casadas pelo caminho do arquivo; se alguma
 * com progresso, anotação ou grifo fosse sumir (ex.: um PDF que viraria anexo), nada é alterado.
 */
export function reorganizeCourse(db: Database, courseId: number, structure: Structure, scan: ScanResult, kept: ReadonlySet<string>): RevalidateResult {
  const used = db
    .prepare(
      `SELECT l.rel_path AS relPath FROM lessons l WHERE l.course_id = ? AND (
         EXISTS (SELECT 1 FROM lesson_progress p WHERE p.lesson_id = l.id)
         OR EXISTS (SELECT 1 FROM notes n WHERE n.lesson_id = l.id)
         OR EXISTS (SELECT 1 FROM pdf_highlights h WHERE h.lesson_id = l.id))`
    )
    .all(courseId) as unknown as { relPath: string }[]
  const lost = used.filter((l) => !kept.has(l.relPath)).length
  if (lost > 0) {
    throw new Error(`Nada foi alterado: ${lost === 1 ? '1 aula com progresso ou anotações deixaria' : `${lost} aulas com progresso ou anotações deixariam`} de existir com esta organização. Escolha outra.`)
  }
  return transaction(db, () => {
    db.prepare('UPDATE courses SET scan_structure = ? WHERE id = ?').run(structure, courseId)
    return revalidateCourse(db, courseId, scan)
  })
}

export function revalidateCourse(db: Database, courseId: number, scan: ScanResult): RevalidateResult {
  const course = db.prepare('SELECT root_path AS root FROM courses WHERE id = ?').get(courseId) as { root: string } | undefined
  // Leitura incompleta do Drive (pasta ilegível, limite estourado): as aulas "que sumiram" podem só não ter sido vistas.
  if (course?.root.startsWith('gdrive:') && scan.warnings.some((w) => w.code === 'unreadable')) {
    throw new Error('Não foi possível ler todas as pastas do curso no Drive agora. Nada foi alterado; tente de novo em instantes.')
  }
  const w = prepareWriters(db)
  const existingModules = new Map(
    (db.prepare('SELECT id, rel_path AS relPath FROM modules WHERE course_id = ?').all(courseId) as unknown as {
      id: number
      relPath: string
    }[]).map((m) => [m.relPath, m.id])
  )
  const existingLessons = new Map(
    (
      db
        .prepare('SELECT id, rel_path AS relPath, file_size AS size, mtime_ms AS mtimeMs FROM lessons WHERE course_id = ?')
        .all(courseId) as unknown as { id: number; relPath: string; size: number; mtimeMs: number }[]
    ).map((l) => [l.relPath, l])
  )

  const updateModule = db.prepare('UPDATE modules SET parent_id = ?, title = ?, position = ? WHERE id = ?')
  const updateLesson = db.prepare('UPDATE lessons SET module_id = ?, title = ?, kind = ?, position = ? WHERE id = ?')
  // Arquivo mudou no disco: a duração e uma eventual conversão antiga deixam de valer.
  const updateLessonFile = db.prepare(
    'UPDATE lessons SET file_size = ?, mtime_ms = ?, duration_sec = NULL, converted_file = NULL, converted_at = NULL WHERE id = ?'
  )
  const deleteLesson = db.prepare('DELETE FROM lessons WHERE id = ?')
  const deleteModule = db.prepare('DELETE FROM modules WHERE id = ?')

  const result: RevalidateResult = { added: 0, removed: 0, updated: 0 }
  const keptModules = new Set<number>()
  const keptLessons = new Set<number>()

  transaction(db, () => {
    const saveLessons = (lessons: ScannedLesson[], moduleId: number | null) => {
      lessons.forEach((l, position) => {
        const current = existingLessons.get(l.relPath)
        let lessonId: number
        if (current) {
          lessonId = current.id
          updateLesson.run(moduleId, l.title, l.kind, position, lessonId)
          if (current.size !== l.size || current.mtimeMs !== l.mtimeMs) {
            updateLessonFile.run(l.size, l.mtimeMs, lessonId)
            result.updated++
          }
          w.deleteAssets.run(lessonId)
        } else {
          lessonId = Number(
            w.insertLesson.run(courseId, moduleId, l.title, l.relPath, l.kind, position, l.size, l.mtimeMs).lastInsertRowid
          )
          result.added++
        }
        keptLessons.add(lessonId)
        w.insertAssets(lessonId, l)
      })
    }

    const saveModules = (modules: ScannedModule[], parentId: number | null) => {
      modules.forEach((m, position) => {
        let moduleId = existingModules.get(m.relPath)
        if (moduleId !== undefined) updateModule.run(parentId, m.title, position, moduleId)
        else moduleId = Number(w.insertModule.run(courseId, parentId, m.title, m.relPath, position).lastInsertRowid)
        keptModules.add(moduleId)
        saveLessons(m.lessons, moduleId)
        saveModules(m.children, moduleId)
      })
    }

    saveLessons(scan.lessons, null)
    saveModules(scan.modules, null)

    // Aulas primeiro: as mantidas já foram movidas para os módulos novos antes de apagar os antigos.
    // A aula que sumiu não é uma exclusão para os outros dispositivos: anotações e progresso dela ficam guardados.
    const gone = [...existingLessons.entries()].filter(([, l]) => !keptLessons.has(l.id))
    if (course && gone.length > 0) parkSyncRows(db, course.root, gone.map(([rel]) => rel))
    withoutSyncLog(db, () => {
      for (const [, l] of gone) {
        deleteLesson.run(l.id)
        result.removed++
      }
      for (const id of existingModules.values()) if (!keptModules.has(id)) deleteModule.run(id)
    })

    db.prepare('UPDATE courses SET structure = ?, updated_at = unixepoch() WHERE id = ?').run(scan.structure, courseId)
    // O scan traz títulos no padrão; as regras do curso, se houver, valem por cima.
    if (getCourseRow(db, courseId).titleRules) retitleCourse(db, courseId)
  })

  return result
}
