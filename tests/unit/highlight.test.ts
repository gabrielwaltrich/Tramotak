import { describe, expect, it } from 'vitest'
import { highlightFill, hueColor, isHighlightColor, noteComment, quoteBlock } from '../../src/shared/pdf'

describe('destaques do PDF', () => {
  it('aceita qualquer cor em #rrggbb, além das padrão', () => {
    expect(isHighlightColor('yellow')).toBe(true)
    expect(isHighlightColor('#8a2be2')).toBe(true)
    expect(isHighlightColor('red; x')).toBe(false)
    expect(highlightFill('#ff8000')).toBe('rgb(255 128 0 / 0.38)')
    expect(hueColor(0, 50)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('reconhece a anotação de um trecho', () => {
    expect(noteComment(`${quoteBlock('um trecho')}\n\nideia`, 'um trecho')).toBe('ideia')
    expect(noteComment('> um trecho', 'um trecho')).toBe('')
    expect(noteComment('> um trecho maior', 'um trecho')).toBeNull()
    expect(noteComment('solta', '')).toBeNull()
  })
})
