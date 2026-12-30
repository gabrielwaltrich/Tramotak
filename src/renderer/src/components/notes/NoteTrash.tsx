import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { formatClock, plural } from '@shared/format'
import { errorMessage } from '../../lib/api'
import { Button } from '../Button'
import { RichText } from '../RichText'
import { useToast } from '../Toast'

/** Anotações apagadas: dá para restaurar ou esvaziar (aí somem de vez). */
export function NoteTrash() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const trash = useQuery({ queryKey: ['notes', 'trash'], queryFn: () => window.api.notes.trash(), staleTime: 0 })
  const run = useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const list = trash.data ?? []

  if (trash.isSuccess && list.length === 0) return <p className="py-10 text-center text-sm text-muted">A lixeira está vazia.</p>

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">{plural(list.length, 'anotação apagada', 'anotações apagadas')}</p>
        <Button
          variant="ghost"
          disabled={list.length === 0}
          onClick={() => {
            if (!confirming) return setConfirming(true)
            setConfirming(false)
            run.mutate(() => window.api.notes.emptyTrash())
          }}
        >
          {confirming ? 'Apagar de vez? Clique de novo' : 'Esvaziar lixeira'}
        </Button>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface" aria-label="Lixeira">
        {list.map((n) => (
          <li key={n.id} className="flex items-start gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="mb-0.5 truncate text-xs text-muted">
                {n.courseTitle} · {n.lessonTitle}
                {n.page !== null ? ` · página ${n.page}` : n.timestampSec !== null ? ` · ${formatClock(n.timestampSec)}` : ''}
              </p>
              <RichText styled text={n.body} className="block text-sm break-words select-text" />
            </div>
            <Button variant="ghost" onClick={() => run.mutate(() => window.api.notes.restore(n.id))}>
              <RotateCcw size={14} /> Restaurar
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}
