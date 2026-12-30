/** Aparência da legenda no vídeo (as cores e sombras ficam em `styles/index.css`, por `data-cue`). */
export const SUBTITLE_STYLES = [
  { id: 'soft', label: 'Suave' },
  { id: 'outline', label: 'Só contorno' },
  { id: 'yellow', label: 'Amarela' },
  { id: 'box', label: 'Caixa preta' }
] as const

export const SUBTITLE_SIZES = [
  { id: 'sm', label: 'Pequena' },
  { id: 'md', label: 'Média' },
  { id: 'lg', label: 'Grande' }
] as const

export interface SubtitleLook {
  style: (typeof SUBTITLE_STYLES)[number]['id']
  size: (typeof SUBTITLE_SIZES)[number]['id']
  /** Cor do texto (`#rrggbb`); `null` = a do estilo. */
  color: string | null
  /** Cor do fundo, `'none'` para nenhum; `null` = o do estilo. */
  background: string | null
  /** Opacidade do fundo escolhido, de 10 a 100. */
  opacity: number
}

export const DEFAULT_SUBTITLE_LOOK: SubtitleLook = { style: 'soft', size: 'md', color: null, background: null, opacity: 70 }

const HEX = /^#[0-9a-f]{6}$/i

/** Regras de `::cue` para as cores escolhidas (vazio = só o estilo). */
export function cueCss(look: SubtitleLook): string {
  const rules: string[] = []
  if (look.color) rules.push(`color: ${look.color};`)
  if (look.background === 'none') rules.push('background-color: transparent;')
  else if (look.background) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.background!.slice(i, i + 2), 16))
    rules.push(`background-color: rgb(${r} ${g} ${b} / ${look.opacity}%);`)
  }
  // Mais específica que as regras de cada estilo, para valer por cima delas.
  return rules.length ? `video[data-cue][data-cue-size]::cue { ${rules.join(' ')} }` : ''
}

export function normalizeSubtitleLook(value: unknown): SubtitleLook {
  const v = (value ?? {}) as Partial<SubtitleLook>
  return {
    style: SUBTITLE_STYLES.some((s) => s.id === v.style) ? v.style! : DEFAULT_SUBTITLE_LOOK.style,
    size: SUBTITLE_SIZES.some((s) => s.id === v.size) ? v.size! : DEFAULT_SUBTITLE_LOOK.size,
    color: typeof v.color === 'string' && HEX.test(v.color) ? v.color : null,
    background: v.background === 'none' || (typeof v.background === 'string' && HEX.test(v.background)) ? v.background : null,
    opacity: Number.isFinite(v.opacity) ? Math.min(100, Math.max(10, Math.round(v.opacity!))) : DEFAULT_SUBTITLE_LOOK.opacity
  }
}
