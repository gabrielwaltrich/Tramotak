import { useState } from 'react'
import { Scissors } from 'lucide-react'
import type { WordRange } from '@shared/readAlong'

const link = 'inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-surface-2'

/** Escolher de qual palavra até qual palavra treinar: um clique na primeira, outro na última. */
export function PhrasePicker({ text, range, onChange }: { text: string; range: WordRange | null; onChange: (range: WordRange | null) => void }) {
  const [open, setOpen] = useState(false)
  const [first, setFirst] = useState<number | null>(null)
  const all = text.split(/\s+/).filter(Boolean)
  if (all.length < 3) return null

  const pick = (index: number) => {
    if (first === null) return setFirst(index)
    onChange({ from: Math.min(first, index), to: Math.max(first, index) })
    setFirst(null)
    setOpen(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((v) => !v)
            setFirst(null)
          }}
          className={link}
        >
          <Scissors size={13} /> Escolher trecho
        </button>
        {range && (
          <>
            <span className="text-xs text-muted">
              Treinando {range.to - range.from + 1} de {all.length} palavras
            </span>
            <button type="button" onClick={() => onChange(null)} className={link}>
              Frase inteira
            </button>
          </>
        )}
      </div>
      {open && (
        <div role="group" aria-label="Palavras da frase" className="rounded-lg border border-border p-2 leading-loose">
          <p className="mb-1 text-xs text-muted">{first === null ? 'Clique na primeira palavra do trecho.' : 'Agora clique na última.'}</p>
          {all.map((word, i) => (
            <button key={i} type="button" onClick={() => pick(i)} className={`mr-1 rounded px-1 ${first === i ? 'bg-accent text-on-accent' : 'hover:bg-surface-2'}`}>
              {word}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
