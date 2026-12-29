import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { errorMessage } from '../../lib/api'
import { lyricsSearchUrl } from '../../lib/lyricsSearch'
import { Button } from '../Button'
import { TextArea } from '../Field'
import { useToast } from '../Toast'

/** Guia Tradução: o texto em português que a pessoa colou, separado do original. */
export function TranslationPanel({ lessonId, title }: { lessonId: number; title: string }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const queryKey = ['read-along', lessonId]
  const data = useQuery({ queryKey, queryFn: () => window.api.lessons.readAlong(lessonId), staleTime: 0 })
  const [draft, setDraft] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (text: string) => window.api.lessons.setPastedTranslation(lessonId, text),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey })
      setDraft(null)
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  if (data.isPending) return <Loader2 className="mx-auto my-6 animate-spin text-muted" />
  if (data.isError) return <p className="py-3 text-sm text-red-400">{errorMessage(data.error)}</p>
  const saved = data.data.pastedTranslation
  const search = (
    <a href={lyricsSearchUrl(title)} target="_blank" rel="noreferrer" className="text-xs text-accent underline">
      Procurar a tradução no letras.mus.br
    </a>
  )

  if (saved && draft === null) {
    return (
      <div>
        <div className="mb-2 flex items-center justify-end gap-3">
          {search}
          <Button type="button" variant="ghost" onClick={() => setDraft(saved)}>
            Editar
          </Button>
        </div>
        <p className="max-h-[50vh] overflow-y-auto leading-relaxed whitespace-pre-line select-text">{saved}</p>
      </div>
    )
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(draft ?? '')
      }}
    >
      <TextArea
        value={draft ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        rows={10}
        aria-label="Tradução"
        placeholder="Cole aqui a tradução em português"
        className="w-full"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={save.isPending || (!draft?.trim() && !saved)}>
          {draft?.trim() || !saved ? 'Salvar tradução' : 'Apagar tradução'}
        </Button>
        {saved && (
          <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
            Cancelar
          </Button>
        )}
        {search}
      </div>
    </form>
  )
}
