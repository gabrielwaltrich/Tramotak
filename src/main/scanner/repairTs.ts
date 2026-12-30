import { join } from 'node:path'
import type { Database } from '../db/database'
import { sniffMpegTs } from './scan'

/**
 * Curso importado antes de o app reconhecer o vídeo `.ts`: a aula ficou como material. Ao abrir, confere o arquivo e,
 * se for vídeo, passa a tratá-la como vídeo (e o player converte), sem precisar revalidar a pasta.
 */
export async function repairTsLesson(db: Database, lessonId: number): Promise<void> {
  const row = db
    .prepare('SELECT l.kind, l.rel_path AS rel, c.root_path AS root FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?')
    .get(lessonId) as { kind: string; rel: string; root: string } | undefined
  if (!row || row.kind === 'video' || !/\.ts$/i.test(row.rel) || row.root.startsWith('gdrive:')) return
  if (await sniffMpegTs(join(row.root, row.rel))) db.prepare("UPDATE lessons SET kind = 'video' WHERE id = ?").run(lessonId)
}
