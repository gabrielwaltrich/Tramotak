import { afterEach, describe, expect, it } from 'vitest'
import { insertScannedCourse, reorganizeCourse } from '../../src/main/db/courses'
import { openDatabase } from '../../src/main/db/database'
import { scanCourse } from '../../src/main/scanner/scan'
import type { Structure } from '@shared/course'
import { makeCourse } from '../helpers/fixture'

describe('organizar pastas de um curso já importado', () => {
  let cleanup: (() => Promise<void>) | null = null
  afterEach(async () => cleanup?.())

  const setup = async () => {
    const course = await makeCourse(['Level 1/1. Aula.mp4', 'Level 1/Extra/2. Aula.mp4', 'Level 2/Texto.pdf', 'Level 2/Texto.mp4'])
    cleanup = course.cleanup
    const db = openDatabase(':memory:')
    const scan = (structure: Structure) => scanCourse(course.root, { structure, numbering: 'none' })
    const id = insertScannedCourse(db, { title: 'Inglês', rootPath: course.root, numbering: 'none', scanStructure: 'flat' }, await scan('flat'))
    const reorganize = async (structure: Structure) => {
      const result = await scan(structure)
      const paths: string[] = result.lessons.map((l) => l.relPath)
      const walk = (mods: typeof result.modules) => mods.forEach((m) => (paths.push(...m.lessons.map((l) => l.relPath)), walk(m.children)))
      walk(result.modules)
      return reorganizeCourse(db, id, structure, result, new Set(paths))
    }
    const rows = (sql: string) => db.prepare(sql).all()
    return { db, reorganize, rows }
  }

  it('monta os módulos pelas pastas e mantém as anotações', async () => {
    const { db, reorganize, rows } = await setup()
    db.exec("INSERT INTO notes (lesson_id, body_md) SELECT id, 'minha' FROM lessons WHERE rel_path = 'Level 1/Extra/2. Aula.mp4'")
    await reorganize('submodules')
    expect(rows('SELECT title FROM modules ORDER BY rel_path')).toEqual([{ title: 'Level 1' }, { title: 'Extra' }, { title: 'Level 2' }])
    expect(rows('SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 1 }])
    expect(rows('SELECT scan_structure AS s FROM courses')).toEqual([{ s: 'submodules' }])
  })

  it('não altera nada se uma aula com anotação fosse sumir', async () => {
    const { db, rows } = await setup()
    db.exec("INSERT INTO notes (lesson_id, body_md) SELECT id, 'no pdf' FROM lessons LIMIT 1")
    const scan = { structure: 'flat' as const, lessons: [], modules: [], warnings: [], stats: { modules: 0, lessons: 0, videos: 0, subtitles: 0, attachments: 0, totalBytes: 0 } }
    expect(() => reorganizeCourse(db, 1, 'modules', scan, new Set())).toThrow('Nada foi alterado')
    expect(rows('SELECT scan_structure AS s FROM courses')).toEqual([{ s: 'flat' }])
    expect(rows('SELECT COUNT(*) AS n FROM notes')).toEqual([{ n: 1 }])
  })
})
