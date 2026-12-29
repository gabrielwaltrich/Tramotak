import { wordKey, type NewWord, type SavedWord } from '@shared/words'
import type { Database } from './database'

export function listWords(db: Database): SavedWord[] {
  const rows = db
    .prepare(
      `SELECT w.id, w.word, w.meaning, w.sentence, w.lesson_id AS lessonId, w.timestamp_sec AS timestampSec, w.learned, w.translation, w.page, w.asset_path AS assetPath,
              w.created_at AS createdAt, c.title AS courseTitle, l.title AS lessonTitle
         FROM words w LEFT JOIN lessons l ON l.id = w.lesson_id LEFT JOIN courses c ON c.id = l.course_id
        ORDER BY w.created_at DESC, w.id DESC`
    )
    .all() as unknown as (Omit<SavedWord, 'learned'> & { learned: number })[]
  return rows.map((r) => ({ ...r, learned: r.learned === 1 }))
}

/** Guarda a palavra. Já guardada: volta a ser nova e só ganha o que estava faltando (significado, frase). */
export function saveWord(db: Database, input: NewWord): void {
  const word = String(input?.word ?? '').trim().slice(0, 100)
  if (!word) throw new Error('Palavra vazia')
  const lessonId = Number.isInteger(input.lessonId) && db.prepare('SELECT 1 FROM lessons WHERE id = ?').get(input.lessonId!) ? input.lessonId! : null
  const at = typeof input.timestampSec === 'number' && Number.isFinite(input.timestampSec) ? Math.max(0, input.timestampSec) : null
  const page = Number.isInteger(input.page) && input.page! >= 1 ? input.page! : null
  const assetPath = page !== null && typeof input.assetPath === 'string' ? input.assetPath : null
  db.prepare(
    `INSERT INTO words (word, word_key, meaning, translation, sentence, lesson_id, timestamp_sec, page, asset_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (word_key) DO UPDATE SET learned = 0,
       meaning = CASE WHEN excluded.meaning <> '' THEN excluded.meaning ELSE meaning END,
       translation = CASE WHEN excluded.translation <> '' THEN excluded.translation ELSE translation END,
       sentence = CASE WHEN sentence = '' THEN excluded.sentence ELSE sentence END`
  ).run(word, wordKey(word), String(input.meaning ?? '').trim().slice(0, 500), String(input.translation ?? '').trim().slice(0, 300), String(input.sentence ?? '').trim().slice(0, 1000), lessonId, at, page, assetPath)
}

export function updateWord(db: Database, id: number, patch: { meaning?: unknown; learned?: unknown }): void {
  if (typeof patch?.meaning === 'string') db.prepare('UPDATE words SET meaning = ? WHERE id = ?').run(patch.meaning.trim().slice(0, 500), id)
  if (typeof patch?.learned === 'boolean') db.prepare('UPDATE words SET learned = ? WHERE id = ?').run(patch.learned ? 1 : 0, id)
}

export function deleteWord(db: Database, id: number): void {
  db.prepare('DELETE FROM words WHERE id = ?').run(id)
}
