import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
        <span className="rounded px-2 py-0.5" style={{ ...PREVIEW[look.style], fontSize: SIZE[look.size] }}>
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
