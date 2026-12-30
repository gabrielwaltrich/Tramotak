import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Clock, Layers, Loader2, NotebookPen, Pencil, Plus, StickyNote, Trash2 } from 'lucide-react'
import type { Note } from '@shared/course'
import { formatClock } from '@shared/format'
import { noteWhere, type NoteEntry } from '@shared/notes'
import { errorMessage, queryKeys } from '../../lib/api'
import { Button } from '../Button'
import { useToast } from '../Toast'
import { CardFromNoteDialog } from '../flashcards/CardFromNoteDialog'
import { SendToNotebookDialog } from '../notes/SendToNotebookDialog'
import { editedTime, NoteTimeField } from '../notes/NoteTimeField'
import { RichEditor } from '../RichEditor'
import { RichText } from '../RichText'

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

const isSubmit = (e: React.KeyboardEvent) => e.key === 'Enter' && (e.ctrlKey || e.metaKey)

function TimeChip({ seconds, onClick }: { seconds: number; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      title={onClick ? 'Ir para este ponto do vídeo' : undefined}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-accent-soft px-1.5 text-xs font-medium text-accent tabular-nums hover:brightness-125 disabled:cursor-default"
    >
      <Clock size={12} /> {formatClock(seconds)}
    </button>
  )
}

function PageChip({ note, onClick }: { note: Note; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      title={onClick ? 'Abrir o PDF nesta página' : undefined}
      className="inline-flex h-6 max-w-40 shrink-0 items-center gap-1 rounded bg-accent-soft px-1.5 text-xs font-medium text-accent tabular-nums hover:brightness-125 disabled:cursor-default"
    >
      <BookOpen size={12} className="shrink-0" /> <span className="truncate">{noteWhere(note)}</span>
    </button>
  )
}

function NoteItem({ note, onSeek, onOpenPage, lessonId, onMakeCard, onSend }: {
  note: Note
  onSeek?: (sec: number) => void
  onOpenPage?: (page: number, assetPath: string | null, focus?: string) => void
  lessonId: number
  onMakeCard: (note: Note) => void
  onSend: (note: Note) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note.body)
  const [time, setTime] = useState('')
  const newTime = editedTime(time, note.timestampSec)
  const [confirming, setConfirming] = useState(false)
  const queryClient = useQueryClient()
  const toast = useToast()
  const key = queryKeys.notes(lessonId)

  const update = useMutation({
    mutationFn: () => window.api.notes.update(note.id, draft, newTime ?? undefined),
    onSuccess: (saved) => {
      queryClient.setQueryData<Note[]>(key, (list) => list?.map((n) => (n.id === saved.id ? saved : n)))
      // Mudar o horário pode mudar a ordem, que vem do banco.
      void queryClient.invalidateQueries({ queryKey: key })
      setEditing(false)
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  const remove = useMutation({
    mutationFn: () => window.api.notes.delete(note.id),
    onSuccess: () => queryClient.setQueryData<Note[]>(key, (list) => list?.filter((n) => n.id !== note.id)),
    onError: (error) => toast(errorMessage(error), 'error')
  })

  return (
    <li className="group flex gap-3 rounded-lg px-2 py-2.5 hover:bg-surface-2">
      {note.page !== null ? (
        <PageChip note={note} onClick={onOpenPage ? () => onOpenPage(note.page!, note.assetPath, `n${note.id}`) : undefined} />
      ) : note.timestampSec !== null ? (
        <TimeChip seconds={note.timestampSec} onClick={onSeek ? () => onSeek(note.timestampSec!) : undefined} />
      ) : (
        <StickyNote size={16} className="mt-1 shrink-0 text-muted" />
      )}

      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="space-y-2">
            <RichEditor
                value={draft}
                onChange={setDraft}
                onKeyDown={(e) => {
                  if (isSubmit(e) && newTime !== null) update.mutate()
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    setEditing(false)
                    setDraft(note.body)
                  }
                }}
                autoFocus
                label="Editar anotação"
              className="min-h-24"
            />
            {note.timestampSec !== null && <NoteTimeField value={time} onChange={setTime} invalid={newTime === null} />}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => (setEditing(false), setDraft(note.body))}>
                Cancelar
              </Button>
              <Button onClick={() => update.mutate()} disabled={!draft.trim() || newTime === null || update.isPending}>
                Salvar
              </Button>
            </div>
          </div>
        ) : (
          <>
            <RichText styled text={note.body} className="block text-sm break-words select-text" />
            {note.updatedAt > note.createdAt && <p className="mt-0.5 text-xs text-muted">editada</p>}
          </>
        )}
      </div>

      {!editing &&
        (confirming ? (
          <div className="flex shrink-0 items-center gap-1 text-xs">
            <span className="text-muted">Excluir?</span>
            <button type="button" onClick={() => remove.mutate()} className="rounded px-1.5 py-0.5 text-red-400 hover:bg-red-500/10">
              Sim
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded px-1.5 py-0.5 text-muted hover:bg-surface">
              Não
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
            <button type="button" onClick={() => onMakeCard(note)} aria-label="Criar flashcard" title="Criar flashcard" className="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-text">
              <Layers size={14} />
            </button>
            <button type="button" onClick={() => onSend(note)} aria-label="Enviar para caderno" title="Enviar para caderno" className="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-text">
              <NotebookPen size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setTime(note.timestampSec === null ? '' : formatClock(note.timestampSec))
                setEditing(true)
              }}
              aria-label="Editar anotação" className="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-text">
              <Pencil size={14} />
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label="Excluir anotação" className="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-red-400">
              <Trash2 size={14} />
            </button>
          </div>
        ))}
    </li>
  )
}

/**
 * Anotações da aula. `N` (fora de campos de texto) abre o editor já com o horário atual do vídeo;
 * Ctrl/Cmd+Enter salva, Esc cancela.
 */
export function NotesPanel({ lessonId, lessonTitle, course, notes, loading, getTime, onSeek, getPage, onOpenPage }: {
  lessonId: number
  lessonTitle: string
  course: { id: number; title: string }
  notes: Note[]
  loading: boolean
  /** Horário atual do vídeo; `null` quando a aula não é vídeo. */
  getTime: () => number | null
  onSeek?: (sec: number) => void
  /** Página atual do PDF da aula; `null`/ausente quando a aula não é PDF. */
  getPage?: () => number | null
  /** Abre o PDF (da aula ou de um anexo) numa página. */
  onOpenPage?: (page: number, assetPath: string | null, focus?: string) => void
}) {
  const [composing, setComposing] = useState<{ timestampSec: number | null; page: number | null } | null>(null)
  const [cardNote, setCardNote] = useState<Note | null>(null)
  const [sending, setSending] = useState<Note[] | null>(null)
  // O diálogo de envio trabalha com anotações que conhecem a aula e o curso.
  const asEntries = (list: Note[]): NoteEntry[] =>
    list.map((n) => ({ ...n, lessonTitle, lessonKind: 'video', courseId: course.id, courseTitle: course.title, modulePath: [], lessonOrder: 0 }))
  const [draft, setDraft] = useState('')
  const composerRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()
  const toast = useToast()

  const start = () => {
    const page = getPage?.() ?? null
    setComposing({ timestampSec: page === null ? getTime() : null, page })
    requestAnimationFrame(() => composerRef.current?.querySelector<HTMLElement>('[role=textbox]')?.focus())
  }
  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      e.preventDefault() // sem isso o "n" seria digitado no campo recém-focado
      startRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const cancel = () => {
    setComposing(null)
    setDraft('')
  }

  const create = useMutation({
    mutationFn: () => window.api.notes.create({ lessonId, timestampSec: composing?.timestampSec ?? null, page: composing?.page ?? null, body: draft }),
    onSuccess: () => {
      // A ordem (por horário, página e anexo) vem do banco.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes(lessonId) })
      cancel()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  // Re-renderiza a cada segundo para o botão mostrar o horário do vídeo (ou a página do PDF) atual.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (getTime() === null && !getPage) return
    const timer = setInterval(() => setTick((t) => t + 1), 1000)
    return () => clearInterval(timer)
  }, [getTime, getPage])
  const currentTime = getTime()
  const currentPage = getPage?.() ?? null

  return (
    <div>
      {composing ? (
        <div className="mb-3 space-y-2 rounded-lg border border-accent/40 bg-bg p-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            {composing.page !== null ? (
              `Anotação na página ${composing.page}`
            ) : composing.timestampSec !== null ? (
              <>
                Anotação em <TimeChip seconds={composing.timestampSec} />
              </>
            ) : (
              'Nova anotação'
            )}
          </div>
          <div ref={composerRef}>
            <RichEditor
              autoFocus
              value={draft}
              onChange={setDraft}
              onKeyDown={(e) => {
                if (isSubmit(e) && draft.trim()) create.mutate()
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  cancel()
                }
              }}
              placeholder="Escreva sua anotação…"
              label="Nova anotação"
              className="min-h-20 bg-bg text-sm"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted">Ctrl+Enter salva · Esc cancela</span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={cancel}>
                Cancelar
              </Button>
              <Button onClick={() => create.mutate()} disabled={!draft.trim() || create.isPending}>
                {create.isPending && <Loader2 size={14} className="animate-spin" />} Salvar
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={start}
          className="mb-3 flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2.5 text-sm text-muted hover:border-accent/60 hover:text-text"
        >
          <Plus size={16} />
          {currentPage !== null ? `Anotar na página ${currentPage}` : currentTime !== null ? `Anotar em ${formatClock(currentTime)}` : 'Nova anotação'}
          <kbd className="ml-auto rounded border border-border px-1.5 text-xs">N</kbd>
        </button>
      )}

      {loading ? (
        <div className="grid place-items-center py-6 text-muted">
          <Loader2 size={18} className="animate-spin" />
        </div>
      ) : notes.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">Nenhuma anotação nesta aula ainda.</p>
      ) : (
        <ul className="divide-y divide-border">
          {notes.map((n) => (
            <NoteItem key={n.id} note={n} onSeek={onSeek} onOpenPage={onOpenPage} lessonId={lessonId} onMakeCard={setCardNote} onSend={(note) => setSending([note])} />
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
        <Link to={`/notes?course=${course.id}`} className="text-accent hover:underline">
          Todas as anotações do curso
        </Link>
        {notes.length > 0 && (
          <button type="button" onClick={() => setSending(notes)} className="inline-flex items-center gap-1 text-muted hover:text-text">
            <NotebookPen size={12} /> Enviar as desta aula para um caderno
          </button>
        )}
      </div>
      <CardFromNoteDialog note={cardNote} lessonId={lessonId} course={course} onClose={() => setCardNote(null)} />
      {sending && <SendToNotebookDialog entries={asEntries(sending)} onClose={() => setSending(null)} />}
    </div>
  )
}
