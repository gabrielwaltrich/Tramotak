import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { getCourseCover, insertScannedCourse, listCourseSummaries, setCourseCover } from '../../src/main/db/courses'
import { scanCourse } from '../../src/main/scanner/scan'
import { mediaUrl, parseMediaUrl } from '@shared/media'
import { makeCourse } from '../helpers/fixture'

let db: Database
let cleanup: (() => Promise<void>) | undefined
beforeEach(() => {
  db = openDatabase(':memory:')
})
afterEach(async () => {
  db.close()
  await cleanup?.()
})

describe('capa personalizada do curso', () => {
  it('guarda, devolve e remove a imagem', async () => {
    const fx = await makeCourse(['1. A.mp4'])
    cleanup = fx.cleanup
    const id = insertScannedCourse(db, { title: 'C', rootPath: fx.root, numbering: 'dot', scanStructure: 'auto' }, await scanCourse(fx.root, { structure: 'auto', numbering: 'dot' }))
    expect(listCourseSummaries(db)[0].coverVersion).toBeNull()
    expect(getCourseCover(db, id)).toBeNull()

    setCourseCover(db, id, new Uint8Array([1, 2, 3]))
    expect(Array.from(getCourseCover(db, id)!)).toEqual([1, 2, 3])
    expect(listCourseSummaries(db)[0].coverVersion).not.toBeNull()

    setCourseCover(db, id, null)
    expect(listCourseSummaries(db)[0].coverVersion).toBeNull()
    expect(() => setCourseCover(db, 999, null)).toThrow('Curso não encontrado')
  })

  it('a URL da capa é reconhecida pelo protocolo', () => {
    expect(parseMediaUrl(mediaUrl.cover(7, 123))).toEqual({ type: 'cover', id: 7 })
  })
})
