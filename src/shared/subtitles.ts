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
}

export const DEFAULT_SUBTITLE_LOOK: SubtitleLook = { style: 'soft', size: 'md' }

export function normalizeSubtitleLook(value: unknown): SubtitleLook {
  const v = (value ?? {}) as Partial<SubtitleLook>
  return {
    style: SUBTITLE_STYLES.some((s) => s.id === v.style) ? v.style! : DEFAULT_SUBTITLE_LOOK.style,
    size: SUBTITLE_SIZES.some((s) => s.id === v.size) ? v.size! : DEFAULT_SUBTITLE_LOOK.size
  }
}
