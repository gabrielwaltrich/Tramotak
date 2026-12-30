import { describe, expect, it } from 'vitest'
import { cueCss, normalizeSubtitleLook } from '@shared/subtitles'
import { desktopEntry } from '../../src/main/desktopEntry'

describe('cores da legenda', () => {
  it('sem escolha, vale só o estilo; valores inválidos são descartados', () => {
    const look = normalizeSubtitleLook({ style: 'yellow', color: 'red;}body{', background: 'url(x)', opacity: 500 })
    expect(look).toMatchObject({ color: null, background: null, opacity: 100 })
    expect(cueCss(look)).toBe('')
  })

  it('gera a regra com cor e fundo escolhidos', () => {
    const css = cueCss(normalizeSubtitleLook({ color: '#ffe34d', background: '#000000', opacity: 60 }))
    expect(css).toContain('color: #ffe34d;')
    expect(css).toContain('background-color: rgb(0 0 0 / 60%);')
    expect(cueCss(normalizeSubtitleLook({ background: 'none' }))).toContain('transparent')
  })
})

describe('início automático no Linux', () => {
  it('cita o caminho do executável', () => {
    expect(desktopEntry('/home/a/Meus Apps/Tramotak 100%.AppImage')).toContain('Exec="/home/a/Meus Apps/Tramotak 100%%.AppImage"')
    expect(desktopEntry('/opt/Tramotak/tramotak', true)).toContain('Exec="/opt/Tramotak/tramotak" --na-bandeja')
  })
})
