import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { createNote, deleteNote, emptyNoteTrash, listDeletedNotes, listNotes, restoreNote } from '../../src/main/db/notes'

describe('lixeira de anotações', () => {
  let db: Database
  beforeEach(() => {
    db = openDatabase(':memory:')
    db.exec("INSERT INTO courses (id, title, root_path, structure, numbering) VALUES (1, 'Curso', '/c', 'flat', 'none')")
    db.exec("INSERT INTO lessons (id, course_id, title, rel_path, kind, position, file_size, mtime_ms) VALUES (1, 1, 'Aula', 'a.mp4', 'video', 0, 1, 1)")
  })
  const add = () => createNote(db, { lessonId: 1, timestampSec: 5, body: 'ideia' })

  it('apagar manda para a lixeira e restaurar traz de volta', () => {
    deleteNote(db, add().id)
    expect(listNotes(db, 1)).toEqual([])
    const [gone] = listDeletedNotes(db)
    expect(gone).toMatchObject({ body: 'ideia', timestampSec: 5, lessonTitle: 'Aula', courseTitle: 'Curso' })
    restoreNote(db, gone.id)
    expect(listNotes(db, 1).map((n) => n.body)).toEqual(['ideia'])
    expect(listDeletedNotes(db)).toEqual([])
    expect(() => restoreNote(db, gone.id)).toThrow()
  })

  it('esvaziar apaga de vez; apagar o curso leva a lixeira junto', () => {
    deleteNote(db, add().id)
    emptyNoteTrash(db)
    expect(listDeletedNotes(db)).toEqual([])
    deleteNote(db, add().id)
    db.exec('DELETE FROM courses WHERE id = 1')
    expect(db.prepare('SELECT COUNT(*) AS n FROM deleted_notes').get()).toEqual({ n: 0 })
  })
})
