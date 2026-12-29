import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { ReadAlong } from '@shared/course'
import { isPdfPath, pdfPlainText } from '@shared/pdf'
import { alignSentences, parseLrc, segmentsToLines, splitSentences, splitVerses, type ReadAlongLine, type TimedSegment } from '@shared/readAlong'
import { readText, subtitleSegments } from '../ai/source'
import { localAssetPath, localLessonPath } from '../drive/files'
import { pdfPagesText } from '../pdf/text'
import type { Database } from './database'
import { assetFilePath, lessonOriginalPath } from './lessons'
import { getTranscript } from './media'
import { getInternal, setInternal } from './settings'

/** Guardado pelo caminho no curso, como o PDF do áudio: reescanear recria os anexos. */
const key = (lessonId: number) => `readAlong.${lessonId}`
/** Letra ou texto colado pela pessoa: fica no banco do app, nunca na pasta do curso. */
const pastedKey = (lessonId: number) => `lyrics.${lessonId}`
/** Escolha "texto colado" (nenhum caminho de arquivo começa com dois-pontos). */
export const PASTED = ':pasted'

/** Letra sincronizada baixada da internet (LRC). */
const onlineKey = (lessonId: number) => `onlineLyrics.${lessonId}`
export const ONLINE = ':online'
function onlineLyrics(db: Database, lessonId: number): string | null {
  const text = getInternal(db, onlineKey(lessonId))
  return typeof text === 'string' && text ? text : null
}

function pastedText(db: Database, lessonId: number): string | null {
  const text = getInternal(db, pastedKey(lessonId))
  return typeof text === 'string' && text ? text : null
}

const translationKey = (lessonId: number) => `lyricsTranslation.${lessonId}`
const pastedTranslation = (db: Database, lessonId: number): string | null => {
  const text = getInternal(db, translationKey(lessonId))
  return typeof text === 'string' && text ? text : null
}

/** Um verso por linha, como as letras são publicadas. */
const pastedLines = (text: string) =>
  splitVerses(text) ??
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\[[^\]]*\]$/.test(l))
const withoutExt = (path: string) => path.replace(/\.[^./]+$/, '').toLowerCase()
const isTextPath = (path: string) => isPdfPath(path) || ['.txt', '.md'].includes(extname(path).toLowerCase())

interface TextFile {
  relPath: string
  /** Aula dona do arquivo (a própria, ou a do anexo). */
  lessonId: number
  assetId: number | null
}

function lessonRow(db: Database, lessonId: number) {
  const row = db.prepare("SELECT course_id AS courseId, rel_path AS relPath FROM lessons WHERE id = ? AND kind = 'video'").get(lessonId) as
    | { courseId: number; relPath: string }
    | undefined
  if (!row) throw new Error('Aula de áudio ou vídeo não encontrada')
  return row
}

/** PDFs e textos do curso: aulas e anexos. */
function courseTexts(db: Database, courseId: number): TextFile[] {
  const lessons = db.prepare('SELECT id AS lessonId, rel_path AS relPath, NULL AS assetId FROM lessons WHERE course_id = ?').all(courseId)
  const assets = db
    .prepare(
      `SELECT a.lesson_id AS lessonId, a.rel_path AS relPath, a.id AS assetId FROM lesson_assets a
         JOIN lessons l ON l.id = a.lesson_id WHERE l.course_id = ? AND a.kind = 'attachment'`
    )
    .all(courseId)
  return ([...lessons, ...assets] as unknown as TextFile[])
    .filter((f) => isTextPath(f.relPath))
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'pt-BR', { numeric: true }))
}

async function readSentences(db: Database, file: TextFile): Promise<string[]> {
  const path =
    file.assetId === null
      ? ((await localLessonPath(db, file.lessonId)) ?? lessonOriginalPath(db, file.lessonId))
      : ((await localAssetPath(db, file.assetId)) ?? assetFilePath(db, file.assetId))
  const text = isPdfPath(file.relPath) ? pdfPlainText(await pdfPagesText(path)) : ((await readText(path)) ?? '')
  // Em .txt, letra de música vem um verso por linha; em PDF a quebra de linha é só de diagramação.
  return (extname(file.relPath).toLowerCase() === '.txt' ? splitVerses(text) : null) ?? splitSentences(text)
}

/** `.lrc` com o mesmo nome do áudio: a letra já vem com os horários (só em cursos do computador). */
async function syncedLyrics(db: Database, lessonId: number): Promise<ReadAlongLine[]> {
  try {
    const audio = lessonOriginalPath(db, lessonId)
    return parseLrc(await readFile(audio.slice(0, audio.length - extname(audio).length) + '.lrc', 'utf8'))
  } catch {
    return []
  }
}

async function timedSegments(db: Database, lessonId: number): Promise<{ timing: ReadAlong['timing']; segments: TimedSegment[] }> {
  const transcript = getTranscript(db, lessonId)
  if (transcript?.segments.length) return { timing: 'transcript', segments: transcript.segments }
  const subtitle = await subtitleSegments(db, lessonId)
  // A legenda lida para a IA só tem o início: cada fala vai até a próxima (a última, mais alguns segundos).
  const segments = subtitle.map((s, i) => ({ ...s, end: Math.max(subtitle[i + 1]?.start ?? s.start + 5, s.start + 1) }))
  return { timing: segments.length ? 'subtitle' : null, segments }
}

/**
 * Frases da aula com os horários. Sem escolha da pessoa, tenta os textos com o mesmo nome e os anexos da aula, e só
 * usa um deles se for mesmo o que se fala; senão, mostra as próprias falas.
 */
export async function getReadAlong(db: Database, lessonId: number): Promise<ReadAlong> {
  const lesson = lessonRow(db, lessonId)
  const files = courseTexts(db, lesson.courseId)
  const spoken = await timedSegments(db, lessonId)
  const { segments } = spoken
  // `''` = a pessoa escolheu usar a própria fala.
  const saved = getInternal(db, key(lessonId))
  const chosen = typeof saved === 'string'
  const online = onlineLyrics(db, lessonId)
  const extras = { pasted: pastedText(db, lessonId), pastedTranslation: pastedTranslation(db, lessonId), online: online !== null, options: files.map((f) => ({ relPath: f.relPath, name: basename(f.relPath) })) }
  if (saved === ONLINE && online) return { timing: 'lyrics', lines: parseLrc(online), selected: ONLINE, mismatch: false, ...extras }
  // A letra sincronizada vale mais que a transcrição, a não ser que a pessoa tenha escolhido um texto.
  const lyrics = saved ? [] : await syncedLyrics(db, lessonId)
  if (lyrics.length) {
    return { timing: 'lyrics', lines: lyrics, selected: null, mismatch: false, ...extras }
  }
  const timing = spoken.timing
  const candidates = chosen
    ? files.filter((f) => f.relPath === saved)
    : [
        ...files.filter((f) => withoutExt(f.relPath) === withoutExt(lesson.relPath)),
        ...files.filter((f) => f.lessonId === lessonId && withoutExt(f.relPath) !== withoutExt(lesson.relPath))
      ]

  let lines: ReadAlongLine[] | null = null
  let selected: string | null = null
  let mismatch = false
  const pasted = pastedText(db, lessonId)
  if (timing && pasted && saved === PASTED) {
    lines = alignSentences(pastedLines(pasted), segments)
    selected = PASTED
    mismatch = lines === null
  } else if (timing) {
    for (const file of candidates) {
      const aligned = alignSentences(await readSentences(db, file).catch(() => []), segments)
      if (aligned) {
        lines = aligned
        selected = file.relPath
        break
      }
      if (chosen) {
        selected = file.relPath
        mismatch = true
      }
    }
  }
  return {
    timing,
    lines: lines ?? segmentsToLines(segments),
    selected,
    mismatch,
    ...extras
  }
}

export function setReadAlongText(db: Database, lessonId: number, relPath: unknown): void {
  const lesson = lessonRow(db, lessonId)
  if (relPath !== null && !(relPath === PASTED && pastedText(db, lessonId)) && !(relPath === ONLINE && onlineLyrics(db, lessonId)) && !courseTexts(db, lesson.courseId).some((f) => f.relPath === relPath)) throw new Error('Texto não encontrado neste curso')
  setInternal(db, key(lessonId), relPath ?? '')
}

/** Guarda o texto colado e passa a usá-lo; vazio apaga e volta à escolha automática. */
export function setPastedText(db: Database, lessonId: number, text: unknown): void {
  lessonRow(db, lessonId)
  const clean = typeof text === 'string' ? text.trim().slice(0, 100_000) : ''
  setInternal(db, pastedKey(lessonId), clean)
  setInternal(db, key(lessonId), clean ? PASTED : null)
}

/** Tradução colada: só é mostrada, não entra no alinhamento com o áudio. Vazio apaga. */
export function setPastedTranslation(db: Database, lessonId: number, text: unknown): void {
  lessonRow(db, lessonId)
  setInternal(db, translationKey(lessonId), typeof text === 'string' ? text.trim().slice(0, 100_000) : '')
}

/** Usa a letra escolhida na busca: com horários, vale por si; sem eles, é alinhada como um texto colado. */
export function setOnlineLyrics(db: Database, lessonId: number, text: unknown, synced: unknown): void {
  lessonRow(db, lessonId)
  const clean = typeof text === 'string' ? text.trim().slice(0, 100_000) : ''
  if (!clean) throw new Error('Letra vazia')
  if (synced !== true) return setPastedText(db, lessonId, clean)
  if (!parseLrc(clean).length) throw new Error('A letra veio sem os horários')
  setInternal(db, onlineKey(lessonId), clean)
  setInternal(db, key(lessonId), ONLINE)
}
