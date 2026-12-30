import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlus, X } from 'lucide-react'
import { AI_PROVIDERS } from '@shared/ai'
import { errorMessage, queryKeys } from '../../lib/api'
import { Button } from '../Button'
import { TextInput } from '../Field'
import { useToast } from '../Toast'

export interface MinedWord {
  word: string
  sentence: string
  translation: string | null
  timestampSec: number | null
  page?: number
  assetPath?: string | null
}

/** Palavra clicada: a tradução pela IA aparece ao lado, e a pessoa anota o que entendeu; vira vocabulário ou flashcard. */
export function MineWordForm({ mined, lessonId, onClose }: { mined: MinedWord; lessonId: number; onClose: () => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [meaning, setMeaning] = useState('')
  // Guardada enquanto o app está aberto: clicar de novo na mesma palavra não gasta outro pedido.
  const translation = useQuery({
    queryKey: ['word-translation', mined.word, mined.sentence],
    queryFn: () => window.api.lessons.wordMeaning(mined.word, mined.sentence),
    staleTime: Infinity,
    retry: false
  })
  // Qual IA está traduzindo: um modelo gratuito na fila é o motivo comum de demora.
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: () => window.api.settings.get() })
  const provider = settings.data && settings.data.aiProvider !== 'none' ? settings.data.aiProvider : null
  const who = provider ? `${AI_PROVIDERS[provider].label} · ${settings.data!.aiModels[provider]}` : null
  // Esc fecha sem salvar, mesmo com o foco fora do campo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const own = meaning.trim()
  const ai = translation.data ?? ''

  const save = useMutation({
    mutationFn: async () => {
      const { course } = await window.api.lessons.get(lessonId)
      const deckId = await window.api.decks.forCourse(course.id)
      await window.api.cards.create({
        deckId,
        lessonId,
        timestampSec: mined.timestampSec,
        front: `${mined.word}\n\n${mined.sentence}`,
        back: [...new Set([own, ai, mined.translation])].filter(Boolean).join('\n\n')
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.decks })
      toast('Flashcard criado no baralho do curso', 'success')
      onClose()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  const keep = useMutation({
    mutationFn: async () => {
      // Guardada antes de a tradução chegar: espera o mesmo pedido, sem fazer outro.
      const arrived = ai || (translation.isFetching ? await queryClient.ensureQueryData<string>({ queryKey: ['word-translation', mined.word, mined.sentence], queryFn: () => window.api.lessons.wordMeaning(mined.word, mined.sentence) }).catch(() => '') : '')
      await window.api.words.save({
        word: mined.word,
        sentence: mined.sentence,
        meaning: own,
        translation: arrived,
        lessonId,
        timestampSec: mined.timestampSec,
        page: mined.page ?? null,
        assetPath: mined.assetPath ?? null
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['words'] })
      toast(`“${mined.word}” guardada no Vocabulário`, 'success')
      onClose()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  return (
    <form
      aria-label="Minerar palavra"
      className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent bg-accent-soft p-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <p className="w-full px-1 text-sm" aria-live="polite">
        <strong>{mined.word}</strong>
        {translation.isFetching && <span className="text-muted"> · traduzindo{who ? ` com ${who}` : ''}…</span>}
        {!translation.isFetching && ai && <span> → {ai}</span>}
        {!translation.isFetching && translation.isError && (
          <span className="text-muted">
            {' '}
            · sem tradução: {errorMessage(translation.error)}{' '}
            <button type="button" onClick={() => void translation.refetch()} className="text-accent underline">
              Tentar de novo
            </button>
          </span>
        )}
      </p>
      <TextInput autoFocus value={meaning} onChange={(e) => setMeaning(e.target.value)} placeholder="O que você entendeu (opcional)" aria-label="Meu significado" className="min-w-40 flex-1" />
      <Button type="button" onClick={() => keep.mutate()} disabled={keep.isPending} title="Guardar no Vocabulário como palavra nova">
        <BookmarkPlus size={14} /> Palavra nova
      </Button>
      <Button type="submit" variant="ghost" disabled={save.isPending || (!own && !ai && !mined.translation)}>
        Criar flashcard
      </Button>
      <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-8 place-items-center rounded-md text-muted hover:text-text">
        <X size={14} />
      </button>
    </form>
  )
}
