import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ColorPicker } from './pdf/ColorPicker'
import { SUBTITLE_SIZES, SUBTITLE_STYLES, type SubtitleLook } from '@shared/subtitles'
import { queryKeys } from '../lib/api'

/** Como cada estilo aparece na prévia (o mesmo desenho de `video::cue`). */
const OUTLINE = '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 4px #000'
const PREVIEW: Record<SubtitleLook['style'], React.CSSProperties> = {
  soft: { color: '#fff', background: 'rgb(0 0 0 / 45%)', textShadow: '0 1px 2px #000' },
  outline: { color: '#fff', textShadow: OUTLINE },
  yellow: { color: '#ffe34d', textShadow: OUTLINE },
  box: { color: '#fff', background: 'rgb(0 0 0 / 85%)' }
}
const SIZE = { sm: '0.8rem', md: '1rem', lg: '1.3rem' }

const option = (on: boolean) => `rounded-md border px-3 py-1.5 text-sm ${on ? 'border-accent bg-accent-soft' : 'border-border hover:bg-surface-2'}`

const TEXT_COLORS = [
  { color: '#ffffff', name: 'Branco' },
  { color: '#ffe34d', name: 'Amarelo' },
  { color: '#4ade80', name: 'Verde' },
  { color: '#38bdf8', name: 'Azul' },
  { color: '#f472b6', name: 'Rosa' }
]
const BACKGROUNDS = [
  { color: '#000000', name: 'Preto' },
  { color: '#334155', name: 'Cinza' },
  { color: '#1e3a8a', name: 'Azul-escuro' },
  { color: '#ffffff', name: 'Branco' }
]

function ColorRow({ label, value, colors, extra, onPick }: {
  label: string
  value: string | null
  colors: typeof TEXT_COLORS
  extra: { value: string | null; label: string }[]
  onPick: (color: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const custom = value !== null && value !== 'none' && !colors.some((c) => c.color === value)
  return (
    <div role="group" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 text-sm text-muted">{label}</span>
        {extra.map((e) => (
          <button key={e.label} type="button" aria-pressed={value === e.value} onClick={() => onPick(e.value)} className={option(value === e.value)}>
            {e.label}
          </button>
        ))}
        {colors.map((c) => (
          <button
            key={c.color}
            type="button"
            aria-label={c.name}
            title={c.name}
            aria-pressed={value === c.color}
            onClick={() => onPick(c.color)}
            className={`size-6 rounded-full border ${value === c.color ? 'ring-2 ring-accent' : 'border-border'}`}
            style={{ background: c.color }}
          />
        ))}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={option(custom)}>
          Outra cor
        </button>
      </div>
      {open && <ColorPicker onPick={(color) => onPick(color)} />}
    </div>
  )
}

export function SubtitleSettings() {
  const queryClient = useQueryClient()
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: () => window.api.settings.get() })
  const save = useMutation({
    mutationFn: (subtitles: SubtitleLook) => window.api.settings.update({ subtitles }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings })
  })
  const look = settings.data?.subtitles
  if (!look) return null

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Legenda dos vídeos</h3>
      {/* Fundo claro e escuro juntos, para ver o estilo nos dois casos. */}
      <div className="grid h-28 place-items-end justify-center rounded-lg bg-gradient-to-r from-slate-700 via-slate-400 to-slate-100 pb-3">
        <span
          data-testid="subtitle-preview"
          className="rounded px-2 py-0.5"
          style={{
            ...PREVIEW[look.style],
            fontSize: SIZE[look.size],
            ...(look.color && { color: look.color }),
            ...(look.background && {
              background: look.background === 'none' ? 'transparent' : `color-mix(in srgb, ${look.background} ${look.opacity}%, transparent)`
            })
          }}
        >
          É assim que a legenda vai aparecer.
        </span>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Estilo da legenda">
        {SUBTITLE_STYLES.map((s) => (
          <button key={s.id} type="button" aria-pressed={look.style === s.id} onClick={() => save.mutate({ ...look, style: s.id })} className={option(look.style === s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <ColorRow label="Cor do texto" value={look.color} colors={TEXT_COLORS} extra={[{ value: null, label: 'Do estilo' }]} onPick={(color) => save.mutate({ ...look, color })} />
      <ColorRow
        label="Fundo"
        value={look.background}
        colors={BACKGROUNDS}
        extra={[{ value: null, label: 'Do estilo' }, { value: 'none', label: 'Sem fundo' }]}
        onPick={(background) => save.mutate({ ...look, background })}
      />
      {look.background && look.background !== 'none' && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <span className="w-28">Opacidade</span>
          <input type="range" min={10} max={100} step={5} value={look.opacity} onChange={(e) => save.mutate({ ...look, opacity: Number(e.target.value) })} className="w-48 accent-[var(--accent)]" />
          {look.opacity}%
        </label>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tamanho da legenda">
        {SUBTITLE_SIZES.map((s) => (
          <button key={s.id} type="button" aria-pressed={look.size === s.id} onClick={() => save.mutate({ ...look, size: s.id })} className={option(look.size === s.id)}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}
