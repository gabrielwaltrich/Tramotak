import { meaningPrompt, parseJsonObject, TRANSLATE_BATCH, translationPrompt } from '@shared/readAlong'
import type { Database } from '../db/database'
import { getReadAlong } from '../db/readAlong'
import { getInternal, setInternal } from '../db/settings'

/** Um pedido à IA: instruções e pergunta, devolve o texto da resposta. */
export type Ask = (prompt: { system: string; user: string }) => Promise<string>

/** Traduções guardadas por frase: trocar o texto ou transcrever de novo aproveita as que continuam iguais. */
const key = (lessonId: number) => `translation.${lessonId}`
const saved = (db: Database, lessonId: number) => new Map(Object.entries((getInternal(db, key(lessonId)) ?? {}) as Record<string, string>))

export async function savedTranslations(db: Database, lessonId: number): Promise<(string | null)[]> {
  const { lines } = await getReadAlong(db, lessonId)
  const cache = saved(db, lessonId)
  return lines.map((l) => cache.get(l.text) ?? null)
}

/** Traduz as frases que faltam, guardando a cada lote (um erro no meio não perde o que já veio). */
export async function translateLesson(db: Database, lessonId: number, ask: Ask): Promise<(string | null)[]> {
  const { lines } = await getReadAlong(db, lessonId)
  const cache = saved(db, lessonId)
  const missing = [...new Set(lines.map((l) => l.text))].filter((text) => !cache.has(text))
  for (let i = 0; i < missing.length; i += TRANSLATE_BATCH) {
    const batch = missing.slice(i, i + TRANSLATE_BATCH)
    const answer = parseJsonObject(await ask(translationPrompt(batch)))
    batch.forEach((text, n) => {
      const translation = answer[String(n + 1)]
      if (typeof translation === 'string' && translation.trim()) cache.set(text, translation.trim())
    })
    setInternal(db, key(lessonId), Object.fromEntries(cache))
  }
  return lines.map((l) => cache.get(l.text) ?? null)
}

export async function wordMeaning(word: string, sentence: string, ask: Ask): Promise<string> {
  const meaning = parseJsonObject(await ask(meaningPrompt(word, sentence))).meaning
  if (typeof meaning !== 'string' || !meaning.trim()) throw new Error('A IA não devolveu o significado')
  return meaning.trim()
}
