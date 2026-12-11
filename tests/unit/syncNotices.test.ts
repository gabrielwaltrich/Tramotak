import { describe, expect, it } from 'vitest'
import { FIRST_SYNC_NOTICE, SYNC_DESCRIPTION, deleteCourseSyncNotice } from '../../src/shared/syncNotices'

describe('avisos de sincronização (issue 012)', () => {
  it('o diálogo de excluir avisa dos outros dispositivos quando a sincronização está ligada', () => {
    expect(deleteCourseSyncNotice('gdrive:abc', true)).toMatch(/outros dispositivos/)
  })
  it('sem sincronização, ou em curso local, não há aviso', () => {
    expect(deleteCourseSyncNotice('gdrive:abc', false)).toBeNull()
    expect(deleteCourseSyncNotice('/home/eu/cursos/x', true)).toBeNull()
    expect(deleteCourseSyncNotice(undefined, true)).toBeNull()
  })
  it('o aviso da primeira sincronização menciona cartas e revisões; a descrição não promete flashcards no celular', () => {
    expect(FIRST_SYNC_NOTICE).toMatch(/cartas/)
    expect(FIRST_SYNC_NOTICE).toMatch(/revisões/)
    expect(SYNC_DESCRIPTION).toMatch(/Android ainda não/)
  })
})
