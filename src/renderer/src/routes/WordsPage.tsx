import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookA, Check, Layers, Loader2, PlayCircle, RotateCcw, Trash2 } from 'lucide-react'
import { plural } from '@shared/format'
import { noteLink } from '@shared/notes'
import { matches } from '@shared/search'
import type { SavedWord } from '@shared/words'
import { errorMessage, queryKeys } from '../lib/api'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { Segmented, TextInput } from '../components/Field'
import { useToast } from '../components/Toast'

const iconButton = 'grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text'

/** As palavras novas guardadas durante o estudo. */
/** Volta ao ponto da palavra: no áudio, o início exato da frase, já em "Ler junto"; no PDF, a página. */
const wordLink = (lessonId: number, w: SavedWord) =>
  w.page === null && w.timestampSec !== null ? `/lesson/${lessonId}?t=${w.timestampSec}&aba=ler` : noteLink(lessonId, null, w.page, w.assetPath).slice(1)

export function WordsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [show, setShow] = useState<'new' | 'learned'>('new')
  const words = useQuery({ queryKey: ['words'], queryFn: () => window.api.words.list(), staleTime: 0 })

  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['words'] }),
    onError: (error) => toast(errorMessage(error), 'error')
  })

  const createCard = async (w: SavedWord) => {
    const deckId =
      w.lessonId !== null
        ? await window.api.decks.forCourse((await window.api.lessons.get(w.lessonId)).course.id)
        : ((await window.api.decks.list()).find((d) => d.title === 'Vocabulário')?.id ?? (await window.api.decks.create({ title: 'Vocabulário' })))
    await window.api.cards.create({
      deckId,
      lessonId: w.lessonId,
      timestampSec: w.timestampSec,
      front: [w.word, w.sentence].filter(Boolean).join('\n\n'),
      back: [w.translation, w.meaning].filter(Boolean).join('\n\n')
    })
    await queryClient.invalidateQueries({ queryKey: queryKeys.decks })
    toast('Flashcard criado', 'success')
  }

  const all = words.data ?? []
  const list = all.filter((w) => w.learned === (show === 'learned') && matches(filter, `${w.word} ${w.translation} ${w.meaning} ${w.sentence}`))

  return (
    <div className="h-full overflow-y-auto p-6">
      <PageHeader title="Vocabulário" subtitle={plural(all.filter((w) => !w.learned).length, 'palavra nova', 'palavras novas')} />
      {words.isPending ? (
        <Loader2 className="mx-auto my-10 animate-spin text-muted" />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<BookA size={24} />}
          title="Nenhuma palavra guardada"
          description="Em “Ler junto”, ligue “Minerar palavras” e clique na palavra; num PDF, dê dois cliques nela e escolha “Significado”. Depois use “Palavra nova”."
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Segmented
              label="Situação"
              value={show}
              onChange={setShow}
              options={[
                { value: 'new', label: 'Novas' },
                { value: 'learned', label: 'Aprendidas' }
              ]}
            />
            <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar palavra…" aria-label="Buscar palavra" className="max-w-xs" />
          </div>
          <ul className="space-y-2">
            {list.map((w) => (
              <li key={w.id} className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3">
                <div className="min-w-0 flex-1 select-text">
                  <p className="font-semibold">
                    {w.word}
                    {w.translation && <span className="ml-1.5 font-normal text-muted">({w.translation})</span>}
                  </p>
                  <input
                    key={w.meaning}
                    defaultValue={w.meaning}
                    placeholder="O que você entendeu"
                    aria-label={`Significado de ${w.word}`}
                    onBlur={(e) => e.target.value !== w.meaning && change.mutate(() => window.api.words.update(w.id, { meaning: e.target.value }))}
                    className="w-full rounded border border-transparent bg-transparent text-sm hover:border-border focus:border-border"
                  />
                  {w.sentence && <p className="mt-1 text-sm text-muted">{w.sentence}</p>}
                  {w.courseTitle && (
                    <p className="mt-1 text-xs text-muted">
                      {w.courseTitle} · {w.lessonTitle}
                    </p>
                  )}
                </div>
                {w.lessonId !== null && (
                  <Link to={wordLink(w.lessonId, w)} title="Abrir na aula" aria-label="Abrir na aula" className={iconButton}>
                    <PlayCircle size={16} />
                  </Link>
                )}
                <button type="button" title="Criar flashcard" aria-label="Criar flashcard" className={iconButton} onClick={() => change.mutate(() => createCard(w))}>
                  <Layers size={16} />
                </button>
                <button
                  type="button"
                  title={w.learned ? 'Voltar para novas' : 'Já aprendi'}
                  aria-label={w.learned ? 'Voltar para novas' : 'Já aprendi'}
                  className={iconButton}
                  onClick={() => change.mutate(() => window.api.words.update(w.id, { learned: !w.learned }))}
                >
                  {w.learned ? <RotateCcw size={16} /> : <Check size={16} />}
                </button>
                <button type="button" title="Excluir" aria-label="Excluir" className={iconButton} onClick={() => change.mutate(() => window.api.words.delete(w.id))}>
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="py-6 text-center text-sm text-muted">Nada aqui.</li>}
          </ul>
        </>
      )}
    </div>
  )
}
