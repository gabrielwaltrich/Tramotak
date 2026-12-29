import { beforeEach, describe, expect, it } from 'vitest'
import { listCourseSummaries, setCourseFavorite, setCourseOrder } from '../../src/main/db/courses'
import { openDatabase, type Database } from '../../src/main/db/database'

describe('favoritos e ordem dos cursos', () => {
  let db: Database
  beforeEach(() => {
    db = openDatabase(':memory:')
    const insert = db.prepare("INSERT INTO courses (id, title, root_path, structure, numbering, created_at) VALUES (?, ?, ?, 'flat', 'none', ?)")
    for (const id of [1, 2]) insert.run(id, `Curso ${id}`, `/c${id}`, id)
  })

  it('guarda o favorito e a ordem; curso novo fica sem posição', () => {
    setCourseFavorite(db, 2, true)
    setCourseOrder(db, [2, 2])
    const byId = new Map(listCourseSummaries(db).map((c) => [c.id, c]))
    expect([byId.get(2)!.favorite, byId.get(2)!.position]).toEqual([true, 0])
    expect([byId.get(1)!.favorite, byId.get(1)!.position]).toEqual([false, null])
    setCourseFavorite(db, 2, false)
    expect(listCourseSummaries(db).some((c) => c.favorite)).toBe(false)
    expect(() => setCourseOrder(db, ['1'])).toThrow()
  })
})
