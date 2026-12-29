import { afterEach, describe, expect, it } from 'vitest'
import { savedTranslations, translateLesson } from '../../src/main/ai/readAlong'
import { insertScannedCourse } from '../../src/main/db/courses'
import { openDatabase } from '../../src/main/db/database'
import { saveTranscript } from '../../src/main/db/media'
import { scanCourse } from '../../src/main/scanner/scan'
import { TRANSLATE_BATCH, TRANSLATE_CONTEXT } from '../../src/shared/readAlong'
import { makeCourse } from '../helpers/fixture'

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => cleanup?.())

async function lessonWithSpeech(count: number) {
  const course = await makeCourse(['1.mp4'])
  cleanup = course.cleanup
  const db = openDatabase(':memory:')
  const scan = await scanCourse(course.root, { structure: 'flat', numbering: 'none' })
  insertScannedCourse(db, { rootPath: course.root, title: 'C', numbering: 'none', scanStructure: 'flat' }, scan)
  const { id } = db.prepare('SELECT id FROM lessons').get() as { id: number }
  const segments = Array.from({ length: count }, (_, i) => ({ start: i, end: i + 1, text: `Sentence ${i}.` }))
  saveTranscript(db, id, { provider: 'local', model: 'm', language: 'en', segments })
  return { db, id }
}

describe('tradução da aula', () => {
  it('leva aos lotes seguintes o contexto e o glossário, e refaz sem perder nada se falhar', async () => {
    const { db, id } = await lessonWithSpeech(TRANSLATE_BATCH + 2)
    const sent: { antes: string[][]; glossario: Record<string, string>; frases: Record<string, string>; depois: string[] }[] = []
    const ask = (version: string) => async ({ user }: { user: string }) => {
      const data = JSON.parse(user)
      sent.push(data)
      const frases = Object.fromEntries(Object.keys(data.frases).map((n) => [n, `${version} ${n}`]))
      return JSON.stringify({ frases, glossario: { overfitting: 'sobreajuste' } })
    }

    await translateLesson(db, id, ask('v1'))
    expect(sent).toHaveLength(2)
    expect(sent[0].depois).toHaveLength(2)
    expect(sent[1].antes).toHaveLength(TRANSLATE_CONTEXT)
    expect(sent[1].glossario).toEqual({ overfitting: 'sobreajuste' })

    // Nada falta: não pede de novo.
    await translateLesson(db, id, ask('v2'))
    expect(sent).toHaveLength(2)

    let calls = 0
    const failing = async (prompt: { system: string; user: string }) => {
      if (++calls > 1) throw new Error('sem rede')
      return ask('v3')(prompt)
    }
    await expect(translateLesson(db, id, failing, true)).rejects.toThrow('sem rede')
    const list = await savedTranslations(db, id)
    expect(list[0]).toBe('v3 1')
    expect(list[TRANSLATE_BATCH]).toBe('v1 1')
  })
})
