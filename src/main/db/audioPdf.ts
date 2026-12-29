import { basename } from 'node:path'
import type { AudioPdf, AudioPdfChoice } from '@shared/course'
import { isAudioPath, mediaUrl } from '@shared/media'
import { isPdfPath } from '@shared/pdf'
import type { Database } from './database'
import { getInternal, setInternal } from './settings'

/** Guardado pelo caminho no curso (e não por id): reescanear recria os anexos. */
const key = (lessonId: number) => `audioPdf.${lessonId}`
const withoutExt = (path: string) => path.replace(/\.[^./]+$/, '').toLowerCase()

function audioLesson(db: Database, lessonId: number) {
  const row = db.prepare('SELECT course_id AS courseId, rel_path AS relPath FROM lessons WHERE id = ?').get(lessonId) as
    | { courseId: number; relPath: string }
    | undefined
  if (!row || !isAudioPath(row.relPath)) throw new Error('Aula de áudio não encontrada')
  return row
}

/** Todos os PDFs do curso: aulas em PDF e anexos de qualquer aula. */
function coursePdfs(db: Database, courseId: number): AudioPdfChoice[] {
  const lessons = db.prepare('SELECT id, rel_path AS relPath FROM lessons WHERE course_id = ?').all(courseId) as unknown as { id: number; relPath: string }[]
  const assets = db
    .prepare(
      `SELECT a.id, a.lesson_id AS lessonId, a.rel_path AS relPath FROM lesson_assets a
         JOIN lessons l ON l.id = a.lesson_id WHERE l.course_id = ? AND a.kind = 'attachment'`
    )
    .all(courseId) as unknown as { id: number; lessonId: number; relPath: string }[]
  // `lessonId` e `assetPath` dizem onde os grifos e anotações do PDF ficam guardados (os mesmos de quando ele é aberto na aula dele).
  return [
    ...lessons.map((l) => ({ relPath: l.relPath, lessonId: l.id, assetPath: null, url: mediaUrl.lesson(l.id) })),
    ...assets.map((a) => ({ relPath: a.relPath, lessonId: a.lessonId, assetPath: a.relPath, url: mediaUrl.asset(a.id) }))
  ]
    .filter((p) => isPdfPath(p.relPath))
    .map((p) => ({ ...p, name: basename(p.relPath) }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'pt-BR', { numeric: true }))
}

/** PDF que acompanha o áudio: o escolhido pela pessoa; sem escolha, o de mesmo nome na mesma pasta. */
export function getAudioPdf(db: Database, lessonId: number): AudioPdf {
  const lesson = audioLesson(db, lessonId)
  const options = coursePdfs(db, lesson.courseId)
  // `''` = a pessoa escolheu nenhum.
  const saved = getInternal(db, key(lessonId))
  const selected =
    typeof saved === 'string'
      ? options.find((o) => o.relPath === saved)
      : options.find((o) => withoutExt(o.relPath) === withoutExt(lesson.relPath))
  return { selected: selected?.relPath ?? null, options }
}

export function setAudioPdf(db: Database, lessonId: number, relPath: unknown): void {
  const lesson = audioLesson(db, lessonId)
  if (relPath !== null && !coursePdfs(db, lesson.courseId).some((o) => o.relPath === relPath)) throw new Error('PDF não encontrado neste curso')
  setInternal(db, key(lessonId), relPath ?? '')
}
