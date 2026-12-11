import { describe, expect, it } from 'vitest'
import { compareHlc, formatHlc, HlcClock, isPlausibleHlc, nodeOf, parseHlc } from '@shared/hlc'

describe('relógio lógico híbrido', () => {
  it('formata e lê de volta, e o texto ordena como o tempo', () => {
    const text = formatHlc({ ms: 1763500000000, counter: 3, node: 'a1b2' })
    expect(text).toBe('1763500000000-0003-a1b2')
    expect(parseHlc(text)).toEqual({ ms: 1763500000000, counter: 3, node: 'a1b2' })
    expect(parseHlc('lixo')).toBeNull()
    expect(compareHlc('1763500000000-0003-a1b2', '1763500000000-0010-a1b2')).toBeLessThan(0)
    expect(compareHlc('1763500000001-0000-0000', '1763500000000-ffff-ffff')).toBeGreaterThan(0)
  })

  it('o id do dispositivo vira 4 hexadecimais', () => {
    expect(nodeOf('A1B2C3D4-0000')).toBe('a1b2')
    expect(nodeOf('zz')).toBe('0000')
  })

  it('cada carimbo é maior que o anterior, mesmo com o relógio parado ou voltando', () => {
    let wall = 1000
    const clock = new HlcClock('aaaa', null, () => wall)
    const a = clock.tick()
    const b = clock.tick() // mesmo milissegundo: contador sobe
    wall = 500 // relógio voltou
    const c = clock.tick()
    expect(compareHlc(a, b)).toBeLessThan(0)
    expect(compareHlc(b, c)).toBeLessThan(0)
  })

  it('o que vem depois de ver outro dispositivo ordena depois dele, mesmo com a hora errada', () => {
    const fast = new HlcClock('aaaa', null, () => 1_000_000_000_000 + 3 * 3600_000) // relógio adiantado algumas horas
    const slow = new HlcClock('bbbb', null, () => 1_000_000_000_000)
    const fromFast = fast.tick()
    slow.observe(fromFast)
    expect(compareHlc(fromFast, slow.tick())).toBeLessThan(0)
  })

  it('reinicia do último valor guardado sem repetir carimbo', () => {
    const first = new HlcClock('aaaa', null, () => 5000)
    first.tick()
    const saved = first.current()
    const again = new HlcClock('aaaa', saved, () => 4000)
    expect(compareHlc(saved, again.tick())).toBeLessThan(0)
  })

  it('contador esgotado avança 1 ms em vez de repetir', () => {
    const clock = new HlcClock('aaaa', formatHlc({ ms: 7000, counter: 0xffff, node: 'aaaa' }), () => 7000)
    expect(clock.tick()).toBe('0000000007001-0000-aaaa')
  })

  it('carimbo no futuro (relógio errado) não adianta o relógio', () => {
    const clock = new HlcClock('aaaa', null, () => 1_763_500_000_000)
    clock.tick()
    const before = clock.current()
    clock.observe('9999999999999-0000-bbbb')
    clock.observe('1795036000000-0000-bbbb') // 1 ano à frente
    expect(clock.current()).toBe(before)
    expect(isPlausibleHlc('9999999999999-0000-bbbb', 1_763_500_000_000)).toBe(false)
    expect(isPlausibleHlc('lixo', 1_763_500_000_000)).toBe(false)
    clock.observe(formatHlc({ ms: 1_763_500_000_000 + 3600_000, counter: 0, node: 'bbbb' })) // 1 h à frente vale
    expect(clock.current() > before).toBe(true)
  })

  it('relógio já envenenado no disco é descartado ao iniciar', () => {
    const clock = new HlcClock('aaaa', '9999999999999-0002-aaaa', () => 1_763_500_000_000)
    expect(clock.tick().startsWith('1763500000000')).toBe(true)
  })
})
