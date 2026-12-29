import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlus, Sparkles, X } from 'lucide-react'
import { errorMessage, queryKeys } from '../../lib/api'
import { Button } from '../Button'
import { TextInput } from '../Field'
import { useToast } from '../Toast'

export interface MinedWord {
  word: string
  sentence: string
  translation: string | null
  timestampSec: number | null
}

/** Palavra minerada vira flashcard: a frente tem a palavra e a frase; o verso, o significado. */
export function MineWordForm({ mined, lessonId, autoSuggest = false, onClose }: { mined: MinedWord; lessonId: number; autoSuggest?: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [meaning, setMeaning] = useState('')
  const suggest = useMutation({
    mutationFn: () => window.api.lessons.wordMeaning(mined.word, mined.sentence),
    onSuccess: setMeaning,
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const asked = useRef(false)
  const { mutate: askMeaning } = suggest
  useEffect(() => {
    if (!autoSuggest || asked.current) return
    asked.current = true
    askMeaning()
  }, [autoSuggest, askMeaning])

  const save = useMutation({
    mutationFn: async () => {
      const { course } = await window.api.lessons.get(lessonId)
      const deckId = await window.api.decks.forCourse(course.id)
      await window.api.cards.create({
        deckId,
        lessonId,
        timestampSec: mined.timestampSec,
        front: `${mined.word}\n\n${mined.sentence}`,
        back: [meaning.trim(), mined.translation].filter(Boolean).join('\n\n')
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
    mutationFn: () => window.api.words.save({ word: mined.word, sentence: mined.sentence, meaning, lessonId, timestampSec: mined.timestampSec }),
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
      <strong className="px-1 text-sm">{mined.word}</strong>
      <TextInput autoFocus value={meaning} onChange={(e) => setMeaning(e.target.value)} placeholder="Significado" aria-label="Significado" className="min-w-40 flex-1" />
      <Button type="button" variant="ghost" onClick={() => suggest.mutate()} disabled={suggest.isPending}>
        <Sparkles size={14} /> {suggest.isPending ? 'Buscando…' : 'Sugerir'}
      </Button>
      <Button type="button" onClick={() => keep.mutate()} disabled={keep.isPending} title="Guardar no Vocabulário como palavra nova">
        <BookmarkPlus size={14} /> Palavra nova
      </Button>
      <Button type="submit" variant="ghost" disabled={save.isPending || (!meaning.trim() && !mined.translation)}>
        Criar flashcard
      </Button>
      <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-8 place-items-center rounded-md text-muted hover:text-text">
        <X size={14} />
      </button>
    </form>
  )
}
