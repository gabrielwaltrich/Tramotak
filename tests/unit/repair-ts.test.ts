import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { insertScannedCourse } from '../../src/main/db/courses'
import { openDatabase } from '../../src/main/db/database'
import { repairTsLesson } from '../../src/main/scanner/repairTs'
import { scanCourse } from '../../src/main/scanner/scan'
import { makeCourse } from '../helpers/fixture'

describe('aula .ts importada como material', () => {
  let cleanup: (() => Promise<void>) | null = null
  afterEach(async () => cleanup?.())

  it('vira vídeo ao abrir; código TypeScript continua como está', async () => {
    const course = await makeCourse(['video.ts', 'codigo.ts'])
    cleanup = course.cleanup
    await writeFile(join(course.root, 'video.ts'), 'export const a = 1')
    await writeFile(join(course.root, 'codigo.ts'), 'export const b = 2')
    const db = openDatabase(':memory:')
    insertScannedCourse(db, { title: 'C', rootPath: course.root, numbering: 'none', scanStructure: 'auto' }, await scanCourse(course.root, { structure: 'auto', numbering: 'none' }))
    // Depois da importação o arquivo "era" vídeo o tempo todo: só a detecção antiga não viu.
    await writeFile(join(course.root, 'video.ts'), Buffer.from([0x47, 0x40, 0, 0x10, 0, 0, 1]))
    for (const { id } of db.prepare('SELECT id FROM lessons').all() as { id: number }[]) await repairTsLesson(db, id)
    const kinds = Object.fromEntries((db.prepare('SELECT rel_path AS r, kind FROM lessons').all() as { r: string; kind: string }[]).map((l) => [l.r, l.kind]))
    expect(kinds['video.ts']).toBe('video')
    expect(kinds['codigo.ts']).not.toBe('video')
  })
})
