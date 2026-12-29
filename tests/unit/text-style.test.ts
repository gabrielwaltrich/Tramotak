import { describe, expect, it } from 'vitest'
import { setColor, splitStyles, toggleStyle } from '@shared/textStyle'

describe('formatação das anotações', () => {
  it('lê negrito, itálico e sublinhado, inclusive um dentro do outro', () => {
    expect(splitStyles('a **b *c*** __d__').filter((p) => p.styles.length)).toEqual([
      { value: 'b ', styles: ['bold'] },
      { value: 'c', styles: ['bold', 'italic'] },
      { value: 'd', styles: ['underline'] }
    ])
  })
  it('não formata conta nem nome com sublinhados', () => {
    for (const text of ['2 * 3 * 4', 'meu__arquivo__x', '* item']) expect(splitStyles(text)).toEqual([{ value: text, styles: [] }])
  })
  it('põe e tira a marca da seleção', () => {
    const on = toggleStyle('uma palavra aqui', 4, 12, 'bold')
    expect(on.value).toBe('uma **palavra** aqui')
    expect(toggleStyle(on.value, on.start, on.end, 'bold').value).toBe('uma palavra aqui')
  })
  it('pinta, troca a cor e tira', () => {
    const red = setColor('ver extração aqui', 4, 12, '#ef4444')
    expect(red.value).toBe('ver {#ef4444|extração} aqui')
    expect(setColor(red.value, red.start, red.end, '#3b82f6').value).toBe('ver {#3b82f6|extração} aqui')
    expect(setColor(red.value, red.start, red.end, null).value).toBe('ver extração aqui')
    expect(splitStyles('**{#ef4444|x}**')).toEqual([{ value: 'x', styles: ['bold'], color: '#ef4444' }])
  })
})
