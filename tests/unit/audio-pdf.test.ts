import { afterEach, describe, expect, it } from 'vitest'
import { getAudioPdf, setAudioPdf } from '../../src/main/db/audioPdf'
import { insertScannedCourse } from '../../src/main/db/courses'
import { openDatabase } from '../../src/main/db/database'
import { scanCourse } from '../../src/main/scanner/scan'
import { makeCourse } from '../helpers/fixture'

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => cleanup?.())

describe('PDF que acompanha o áudio', () => {
  it('sugere o de mesmo nome, guarda a escolha (inclusive nenhum) e recusa o que não é PDF do curso', async () => {
    const course = await makeCourse(['1.mp3', '1.pdf', '2.mp3', 'livro.pdf', 'video.mp4', 'video.pdf'])
    cleanup = course.cleanup
    const db = openDatabase(':memory:')
    const scan = await scanCourse(course.root, { structure: 'flat', numbering: 'none' })
    insertScannedCourse(db, { rootPath: course.root, title: 'C', numbering: 'none', scanStructure: 'flat' }, scan)
    const id = (rel: string) => (db.prepare('SELECT id FROM lessons WHERE rel_path = ?').get(rel) as { id: number }).id

    expect(getAudioPdf(db, id('1.mp3')).selected).toBe('1.pdf')
    expect(getAudioPdf(db, id('2.mp3')).selected).toBeNull()
    expect(getAudioPdf(db, id('2.mp3')).options.map((o) => [o.relPath, o.assetPath])).toEqual([
      ['1.pdf', null],
      ['livro.pdf', null],
      ['video.pdf', 'video.pdf']
    ])

    setAudioPdf(db, id('2.mp3'), 'livro.pdf')
    expect(getAudioPdf(db, id('2.mp3')).selected).toBe('livro.pdf')
    setAudioPdf(db, id('1.mp3'), null)
    expect(getAudioPdf(db, id('1.mp3')).selected).toBeNull()

    expect(() => setAudioPdf(db, id('1.mp3'), '../fora.pdf')).toThrow('não encontrado')
    expect(() => getAudioPdf(db, id('video.mp4'))).toThrow('áudio')
  })
})
