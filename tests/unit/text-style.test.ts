import { describe, expect, it } from 'vitest'
import { joinStyles, splitStyles } from '@shared/textStyle'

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
  it('volta do que está na caixa para o texto com marcas, sem perder nada', () => {
    for (const text of ['a **b *c*** __d__', 'ver {#ef4444|extração} aqui', '**{#ef4444|x}**', '> citação\n\n**um**\n*dois*', '***três***']) {
      expect(splitStyles(joinStyles(splitStyles(text)))).toEqual(splitStyles(text))
    }
  })
  it('junta vizinhos com a mesma marca, deixa espaços de fora e não atravessa linha', () => {
    const part = (value: string, ...styles: ('bold' | 'italic')[]) => ({ value, styles })
    expect(joinStyles([part('um ', 'bold'), part('dois', 'bold', 'italic')])).toBe('**um *dois***')
    expect(joinStyles([part(' três ', 'bold')])).toBe(' **três** ')
    expect(joinStyles([part('a\nb', 'italic')])).toBe('*a*\n*b*')
  })
})
