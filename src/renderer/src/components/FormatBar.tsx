import { useRef, useState, type ReactNode } from 'react'
import { Baseline, Bold, Italic, Underline } from 'lucide-react'
import { setColor, toggleStyle, type TextStyle } from '@shared/textStyle'
import { ColorPicker } from './pdf/ColorPicker'

/** Cores que se leem tanto no tema claro quanto no escuro. */
const COLORS = [
  { color: '#ef4444', name: 'Vermelho' },
  { color: '#f97316', name: 'Laranja' },
  { color: '#22c55e', name: 'Verde' },
  { color: '#3b82f6', name: 'Azul' },
  { color: '#a855f7', name: 'Roxo' }
]

const BUTTONS = [
  { style: 'bold', label: 'Negrito', key: 'b', Icon: Bold },
  { style: 'italic', label: 'Itálico', key: 'i', Icon: Italic },
  { style: 'underline', label: 'Sublinhado', key: 'u', Icon: Underline }
] as const

/** Botões (e Ctrl+B, I, U) para formatar o que está selecionado na caixa de texto que vai dentro. */
export function Formatting({ onChange, children }: { onChange: (value: string) => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [palette, setPalette] = useState(false)
  function edit(change: (value: string, start: number, end: number) => { value: string; start: number; end: number }) {
    const area = root.current?.querySelector('textarea')
    if (!area) return
    const next = change(area.value, area.selectionStart, area.selectionEnd)
    onChange(next.value)
    requestAnimationFrame(() => {
      area.focus()
      area.setSelectionRange(next.start, next.end)
    })
  }
  const apply = (style: TextStyle) => edit((v, a, b) => toggleStyle(v, a, b, style))
  const paint = (color: string | null) => {
    setPalette(false)
    edit((v, a, b) => setColor(v, a, b, color))
  }
  return (
    <div
      ref={root}
      className="space-y-1"
      onKeyDown={(e) => {
        const button = (e.ctrlKey || e.metaKey) && BUTTONS.find((b) => b.key === e.key.toLowerCase())
        if (!button) return
        e.preventDefault()
        e.stopPropagation()
        apply(button.style)
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        {BUTTONS.map(({ style, label, key, Icon }) => (
          <button
            key={style}
            type="button"
            // Sem isto o clique tiraria o foco (e a seleção) da caixa de texto.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply(style)}
            aria-label={label}
            title={`${label} (Ctrl+${key.toUpperCase()})`}
            className="rounded-md border border-border p-1.5 text-muted hover:text-text"
          >
            <Icon size={14} />
          </button>
        ))}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPalette((v) => !v)}
          aria-label="Cor da letra"
          aria-expanded={palette}
          title="Cor da letra"
          className="rounded-md border border-border p-1.5 text-muted hover:text-text"
        >
          <Baseline size={14} />
        </button>
      </div>
      {palette && (
        <div>
          <div className="flex items-center gap-2" onMouseDown={(e) => e.preventDefault()}>
            {COLORS.map((c) => (
              <button key={c.color} type="button" onClick={() => paint(c.color)} aria-label={c.name} title={c.name} className="size-5 rounded-full" style={{ background: c.color }} />
            ))}
            <button type="button" onClick={() => paint(null)} className="text-xs text-muted hover:text-text">
              Sem cor
            </button>
          </div>
          <ColorPicker onPick={(color) => paint(color)} />
        </div>
      )}
      {children}
    </div>
  )
}
