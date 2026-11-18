import { DRIVE_ROOT_PREFIX } from '@shared/drive'
import { transaction, type Database } from './database'

export interface RemoteFile {
  courseId: number
  relPath: string
  fileId: string
  size: number
  version: string
}

/** Troca os arquivos remotos de um curso pelos do último scan (o que sumiu do Drive sai da tabela). */
export function saveRemoteFiles(db: Database, courseId: number, files: Map<string, { fileId: string; size: number; version: string }>): void {
  transaction(db, () => {
    db.prepare('DELETE FROM remote_files WHERE course_id = ?').run(courseId)
    const insert = db.prepare('INSERT INTO remote_files (course_id, rel_path, file_id, size, version) VALUES (?, ?, ?, ?, ?)')
    for (const [rel, f] of files) insert.run(courseId, rel, f.fileId, f.size, f.version)
  })
}

const COLUMNS = 'r.course_id AS courseId, r.rel_path AS relPath, r.file_id AS fileId, r.size, r.version'

export function remoteFileOfLesson(db: Database, lessonId: number): RemoteFile | null {
  return (
    (db
      .prepare(
        `SELECT ${COLUMNS} FROM lessons l JOIN courses c ON c.id = l.course_id
           JOIN remote_files r ON r.course_id = l.course_id AND r.rel_path = l.rel_path
          WHERE l.id = ? AND c.root_path LIKE '${DRIVE_ROOT_PREFIX}%'`
      )
      .get(lessonId) as unknown as RemoteFile | undefined) ?? null
  )
}

export function remoteFileOfAsset(db: Database, assetId: number): RemoteFile | null {
  return (
    (db
      .prepare(
        `SELECT ${COLUMNS} FROM lesson_assets a JOIN lessons l ON l.id = a.lesson_id JOIN courses c ON c.id = l.course_id
           JOIN remote_files r ON r.course_id = l.course_id AND r.rel_path = a.rel_path
          WHERE a.id = ? AND c.root_path LIKE '${DRIVE_ROOT_PREFIX}%'`
      )
      .get(assetId) as unknown as RemoteFile | undefined) ?? null
  )
}
