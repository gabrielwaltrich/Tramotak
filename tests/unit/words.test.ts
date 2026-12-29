import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { deleteWord, listWords, saveWord, updateWord } from '../../src/main/db/words'

describe('vocabulário', () => {
  it('guarda cada palavra uma vez, completa o que faltava e marca como aprendida', () => {
    const db = openDatabase(':memory:')
    saveWord(db, { word: 'Bridge', sentence: 'He runs to the bridge.', lessonId: 999 })
    saveWord(db, { word: 'bridge', sentence: 'Outra frase.', meaning: 'ponte' })
    const [word] = listWords(db)
    expect(listWords(db)).toHaveLength(1)
    expect(word).toMatchObject({ word: 'Bridge', meaning: 'ponte', sentence: 'He runs to the bridge.', lessonId: null, learned: false })

    updateWord(db, word.id, { learned: true })
    expect(listWords(db)[0].learned).toBe(true)
    // Guardar de novo quer dizer que ela ainda é nova.
    saveWord(db, { word: 'bridge', sentence: '' })
    expect(listWords(db)[0]).toMatchObject({ learned: false, meaning: 'ponte' })

    deleteWord(db, word.id)
    expect(listWords(db)).toEqual([])
    expect(() => saveWord(db, { word: '  ', sentence: '' })).toThrow()
    db.close()
  })
})
