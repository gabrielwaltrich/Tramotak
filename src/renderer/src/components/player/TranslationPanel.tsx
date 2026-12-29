import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { errorMessage } from '../../lib/api'
import { lyricsSearchUrl } from '../../lib/lyricsSearch'
import { Button } from '../Button'
import { TextArea } from '../Field'
import { useToast } from '../Toast'

/**
 * Guia Tradução, o caminho sem IA: o original e o português colados lado a lado, linha com linha (como no
 * letras.mus.br). O original colado também é o texto de "Ler junto".
 */
export function TranslationPanel({ lessonId, title }: { lessonId: number; title: string }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const queryKey = ['read-along', lessonId]
  const data = useQuery({ queryKey, queryFn: () => window.api.lessons.readAlong(lessonId), staleTime: 0 })
  const [draft, setDraft] = useState<{ original: string; translation: string } | null>(null)
  const save = useMutation({
    mutationFn: async ({ original, translation, before }: { original: string; translation: string; before: string }) => {
      // Só troca o texto de "Ler junto" se a pessoa mexeu no original.
      if (original.trim() && original !== before) await window.api.lessons.setPastedText(lessonId, original)
      await window.api.lessons.setPastedTranslation(lessonId, translation)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey })
      await queryClient.invalidateQueries({ queryKey: ['read-along-translations', lessonId] })
      setDraft(null)
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  if (data.isPending) return <Loader2 className="mx-auto my-6 animate-spin text-muted" />
  if (data.isError) return <p className="py-3 text-sm text-red-400">{errorMessage(data.error)}</p>
  const saved = data.data.pastedTranslation
  // Sem nada colado, o original é o que já aparece em "Ler junto".
  const original = data.data.pasted ?? data.data.lines.map((l) => l.text).join('\n')
  const search = (
    <a href={lyricsSearchUrl(title)} target="_blank" rel="noreferrer" className="text-xs text-accent underline">
      Procurar a letra e a tradução no letras.mus.br
    </a>
  )

  if (saved && draft === null) {
    const left = original.split('\n')
    const right = saved.split('\n')
    return (
      <div>
        <div className="mb-2 flex items-center justify-end gap-3">
          {search}
          <Button type="button" variant="ghost" onClick={() => setDraft({ original, translation: saved })}>
            Editar
          </Button>
        </div>
        <div className="max-h-[50vh] overflow-y-auto leading-relaxed select-text">
          <div className="grid grid-cols-2 gap-x-4 text-xs text-muted">
            <span>Original</span>
            <span>Português</span>
          </div>
          {Array.from({ length: Math.max(left.length, right.length) }, (_, i) => (
            <div key={i} className="grid min-h-4 grid-cols-2 gap-x-4 rounded px-0 py-0.5 hover:bg-surface-2">
              <span>{left[i]}</span>
              <span className="text-muted">{right[i]}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const form = draft ?? { original, translation: saved ?? '' }
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ ...form, before: original })
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <TextArea value={form.original} onChange={(e) => setDraft({ ...form, original: e.target.value })} rows={12} aria-label="Original" placeholder="Cole aqui a letra ou o texto original" className="w-full" />
        <TextArea value={form.translation} onChange={(e) => setDraft({ ...form, translation: e.target.value })} rows={12} aria-label="Tradução" placeholder="Cole aqui a tradução em português" className="w-full" />
      </div>
      <p className="text-xs text-muted">Sem IA: cole os dois, um verso por linha, para ficarem lado a lado. Mudar o original também muda o texto de “Ler junto”.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={save.isPending || (!form.translation.trim() && !saved)}>
          {form.translation.trim() || !saved ? 'Salvar tradução' : 'Apagar tradução'}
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
