import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Highlighter, Loader2, Trash2 } from 'lucide-react'
import { plural } from '@shared/format'
import { noteLink, noteWhere } from '@shared/notes'
import { highlightSwatch } from '@shared/pdf'
import { matches } from '@shared/search'
import { errorMessage } from '../../lib/api'
import { EmptyState } from '../EmptyState'
import { TextInput } from '../Field'
import { useToast } from '../Toast'

/** Destaques: tudo o que foi grifado nos PDFs, para rever os trechos que valeram a pena. */
export function HighlightsList() {
  const [text, setText] = useState('')
  const queryClient = useQueryClient()
  const toast = useToast()
  const highlights = useQuery({ queryKey: ['pdf-highlights', 'all'], queryFn: () => window.api.pdf.allHighlights(), staleTime: 0 })
  const all = highlights.data ?? []
  const visible = all.filter((h) => matches(text, h.text, h.lessonTitle, h.courseTitle))

  if (highlights.isPending)
    return (
      <div className="grid place-items-center py-20 text-muted">
        <Loader2 className="animate-spin" />
      </div>
    )
  if (!all.length)
    return <EmptyState icon={<Highlighter size={22} />} title="Nenhum destaque ainda" description="Selecione um trecho num PDF e pinte com uma cor: ele aparece aqui." />

  return (
    <div>
      <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar nos destaques…" aria-label="Buscar nos destaques" className="mb-3 w-full" />
      <p className="mb-2 text-sm text-muted">{plural(visible.length, 'destaque', 'destaques')}</p>
      <ul className="space-y-2">
        {visible.map((h) => (
          <li key={h.id} className="flex gap-3 rounded-xl border border-border bg-surface p-3">
            <span aria-hidden="true" className="w-1.5 shrink-0 rounded-full" style={{ background: highlightSwatch(h.color) }} />
            <div className="min-w-0 flex-1">
              <p className="break-words select-text">{h.text}</p>
              <Link to={noteLink(h.lessonId, null, h.page, h.assetPath, `g${h.id}`).slice(1)} className="mt-1 block text-xs text-accent hover:underline">
                {h.courseTitle} · {h.lessonTitle} · {noteWhere({ timestampSec: null, page: h.page, assetPath: h.assetPath })}
              </Link>
            </div>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(h.text).then(() => toast('Trecho copiado'))}
              aria-label="Copiar trecho"
              title="Copiar"
              className="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-surface-2 hover:text-text"
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                void window.api.pdf
                  .deleteHighlight(h.id)
                  .then(() => queryClient.invalidateQueries({ queryKey: ['pdf-highlights'] }))
                  .catch((e) => toast(errorMessage(e), 'error'))
              }
              aria-label="Remover destaque"
              title="Remover destaque"
              className="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-surface-2 hover:text-red-400"
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
