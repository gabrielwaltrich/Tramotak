import { GLOSSARY_LIMIT, meaningPrompt, parseJsonObject, TRANSLATE_BATCH, TRANSLATE_CONTEXT, translationPrompt, translationVtt } from '@shared/readAlong'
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
  const translations = lines.map((l) => cache.get(l.text) ?? null)
  // Guardadas com o horário, para a janela flutuante montar a legenda sem reler os arquivos.
  if (translations.some(Boolean)) setInternal(db, cuesKey(lessonId), lines.map((l, i) => ({ start: l.start, end: l.end, text: l.text, translation: translations[i] })))
  return translations
}

const cuesKey = (lessonId: number) => `translationCues.${lessonId}`

/** A tradução já vista na aula em WebVTT; `null` se não houver. */
export function translationTrack(db: Database, lessonId: number, dual: boolean): string | null {
  const cues = (getInternal(db, cuesKey(lessonId)) ?? []) as { start: number | null; end: number | null; text: string; translation: string | null }[]
  return translationVtt(cues, cues.map((c) => c.translation), dual)
}

/** Termos técnicos já traduzidos na aula, para os lotes seguintes usarem os mesmos. */
const glossaryKey = (lessonId: number) => `translationGlossary.${lessonId}`

/**
 * Traduz as frases que faltam (ou todas, com `redo`), guardando a cada lote: um erro no meio não perde o que já veio
 * nem apaga a tradução anterior.
 */
export async function translateLesson(db: Database, lessonId: number, ask: Ask, redo = false, onProgress: (done: number, total: number) => void = () => {}): Promise<(string | null)[]> {
  const { lines } = await getReadAlong(db, lessonId)
  const cache = saved(db, lessonId)
  const texts = [...new Set(lines.map((l) => l.text))]
  const missing = redo ? texts : texts.filter((text) => !cache.has(text))
  const glossary = new Map(Object.entries((redo ? {} : (getInternal(db, glossaryKey(lessonId)) ?? {})) as Record<string, string>))
  onProgress(0, missing.length)
  for (let i = 0; i < missing.length; i += TRANSLATE_BATCH) {
    const batch = missing.slice(i, i + TRANSLATE_BATCH)
    const first = texts.indexOf(batch[0])
    const last = texts.indexOf(batch[batch.length - 1])
    const before = texts.slice(Math.max(0, first - TRANSLATE_CONTEXT), first).flatMap((original) => {
      const translation = cache.get(original)
      return translation ? [{ original, translation }] : []
    })
    const after = texts.slice(last + 1, last + 1 + TRANSLATE_CONTEXT)
    const answer = parseJsonObject(await ask(translationPrompt(batch, { before, after, glossary: Object.fromEntries(glossary) })))
    // Modelos pequenos às vezes devolvem só os números, sem o envelope "frases".
    const translated = asObject(answer.frases) ?? answer
    batch.forEach((text, n) => {
      const translation = translated[String(n + 1)]
      if (typeof translation === 'string' && translation.trim()) cache.set(text, translation.trim())
    })
    for (const [term, translation] of Object.entries(asObject(answer.glossario) ?? {})) {
      if (glossary.size >= GLOSSARY_LIMIT) break
      if (!glossary.has(term) && typeof translation === 'string' && translation.trim()) glossary.set(term, translation.trim())
    }
    setInternal(db, key(lessonId), Object.fromEntries(cache))
    setInternal(db, glossaryKey(lessonId), Object.fromEntries(glossary))
    onProgress(i + batch.length, missing.length)
  }
  return lines.map((l) => cache.get(l.text) ?? null)
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

export async function wordMeaning(word: string, sentence: string, ask: Ask): Promise<string> {
  const meaning = parseJsonObject(await ask(meaningPrompt(word, sentence))).meaning
  if (typeof meaning !== 'string' || !meaning.trim()) throw new Error('A IA não devolveu o significado')
  return meaning.trim()
}
