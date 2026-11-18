/**
 * Relógio lógico híbrido (HLC) da sincronização (docs/SYNC.md §3).
 * Forma: `<ms físico, 13 dígitos>-<contador, 4 hex>-<dispositivo, 4 hex>`; comparado como texto.
 * Uma mudança feita depois de ver outra sempre ordena depois, mesmo com o relógio do aparelho errado.
 */

export interface Hlc {
  ms: number
  counter: number
  node: string
}

const MS_DIGITS = 13
const MAX_COUNTER = 0xffff

/** Os 4 primeiros caracteres hexadecimais do id do dispositivo (desempate determinístico). */
export const nodeOf = (deviceId: string): string => deviceId.replace(/[^0-9a-f]/gi, '').slice(0, 4).toLowerCase().padEnd(4, '0')

export function formatHlc(h: Hlc): string {
  return `${String(h.ms).padStart(MS_DIGITS, '0')}-${h.counter.toString(16).padStart(4, '0')}-${h.node}`
}

export function parseHlc(text: string): Hlc | null {
  const m = /^(\d{13})-([0-9a-f]{4})-([0-9a-f]{4})$/.exec(text)
  return m ? { ms: Number(m[1]), counter: parseInt(m[2], 16), node: m[3] } : null
}

/** Maior `hlc` vence; texto igual = nada a fazer. */
export const compareHlc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Gerador de HLC de um dispositivo. `now` é injetável nos testes. */
export class HlcClock {
  private last: Hlc

  constructor(
    private readonly node: string,
    initial: string | null = null,
    private readonly now: () => number = Date.now
  ) {
    this.last = (initial && parseHlc(initial)) || { ms: 0, counter: 0, node }
  }

  /** Estado a guardar para o próximo início do app. */
  current(): string {
    return formatHlc(this.last)
  }

  /** Novo carimbo para uma mudança local. */
  tick(): string {
    const wall = this.now()
    if (wall > this.last.ms) this.last = { ms: wall, counter: 0, node: this.node }
    else this.last = this.bump(this.last)
    return formatHlc(this.last)
  }

  /** Adianta o relógio ao receber o carimbo de outro dispositivo (assim o que vem depois ordena depois). */
  observe(remote: string): void {
    const r = parseHlc(remote)
    if (!r) return
    const wall = this.now()
    const top = Math.max(wall, this.last.ms, r.ms)
    if (top === this.last.ms && top === r.ms) this.last = { ms: top, counter: Math.min(Math.max(this.last.counter, r.counter) + 1, MAX_COUNTER), node: this.node }
    else if (top === this.last.ms) this.last = this.bump(this.last)
    else if (top === r.ms) this.last = { ms: top, counter: Math.min(r.counter + 1, MAX_COUNTER), node: this.node }
    else this.last = { ms: top, counter: 0, node: this.node }
  }

  private bump(h: Hlc): Hlc {
    // Contador esgotado: avança 1 ms em vez de repetir carimbo.
    return h.counter >= MAX_COUNTER ? { ms: h.ms + 1, counter: 0, node: this.node } : { ms: h.ms, counter: h.counter + 1, node: this.node }
  }
}
