import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, ExternalLink, ListChecks, Loader2, Sparkles, Star } from 'lucide-react'
import type { LessonAssetView, LessonView } from '@shared/course'
import { isAudioPath } from '@shared/media'
import { isPdfPath } from '@shared/pdf'
import { AudioPdfPanel } from '../components/player/AudioPdfPanel'
import { errorMessage, queryKeys } from '../lib/api'
import { VideoPlayer } from '../components/player/VideoPlayer'
import { TextLesson } from '../components/player/TextLesson'
import { DocumentLesson } from '../components/player/DocumentLesson'
import { LessonSidebar } from '../components/player/LessonSidebar'
import { ReadAlongPanel } from '../components/player/ReadAlongPanel'
import { TranslationPanel } from '../components/player/TranslationPanel'
import { NotesPanel } from '../components/player/NotesPanel'
import { TranscriptPanel } from '../components/player/TranscriptPanel'
import { LessonChat } from '../components/ai/LessonChat'
import { ReviewDialog } from '../components/review/ReviewDialog'
import { PdfLesson } from '../components/pdf/PdfLesson'
import { PdfAttachmentDialog } from '../components/pdf/PdfAttachmentDialog'
import type { PdfController } from '../components/pdf/PdfReader'
import { playerPrefs } from '../components/player/prefs'
import { useToast } from '../components/Toast'

const NEXT_COUNTDOWN_SEC = 3
/** Com a revisão pós-aula oferecida, dá tempo de ler e escolher antes de passar para a próxima. */
const NEXT_COUNTDOWN_WITH_REVIEW_SEC = 10

/** Remonta a página a cada aula: estado local (contagem, foco, player) começa do zero. */
export function PlayerPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  // `?t=495` abre a aula nesse segundo (ex.: vindo de uma anotação na busca); `?p=12` abre o PDF na página 12 e,
  // com `&a=caminho`, num anexo PDF da aula.
  const raw = params.get('t')
  const startAt = raw !== null && Number.isFinite(Number(raw)) ? Math.max(0, Number(raw)) : null
  const rawPage = Number(params.get('p'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : null
  const asset = params.get('a')
  const focus = params.get('f')
  return <LessonPlayer key={`${id}:${raw}:${page}:${asset}:${focus}`} lessonId={Number(id)} startAt={startAt} startPage={page} startAsset={asset} startFocus={focus} startReading={params.get('aba') === 'ler'} />
}

function LessonPlayer({ lessonId, startAt, startPage, startAsset, startFocus, startReading }: { lessonId: number; startAt: number | null; startPage: number | null; startAsset: string | null; startFocus: string | null; startReading: boolean }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [autoplay, setAutoplay] = useState(playerPrefs.autoplay)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [tab, setTab] = useState<'notes' | 'readalong' | 'translation' | 'transcript' | 'ai' | 'attachments'>(startReading ? 'readalong' : 'notes')
  // Revisão pós-aula: oferta depois de concluir e a janela das perguntas.
  const [offer, setOffer] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const playerRef = useRef<HTMLDivElement>(null)
  // PDFs: leitor da aula e o anexo aberto no leitor (com a página).
  const pdfRef = useRef<PdfController | null>(null)
  const [reading, setReading] = useState<{ relPath: string; page: number | null; focus?: string | null } | null>(startAsset ? { relPath: startAsset, page: startPage, focus: startFocus } : null)

  const lesson = useQuery({ queryKey: queryKeys.lesson(lessonId), queryFn: () => window.api.lessons.get(lessonId), staleTime: 0 })
  const courseId = lesson.data?.course.id
  const course = useQuery({
    queryKey: queryKeys.course(courseId ?? -1),
    queryFn: () => window.api.courses.get(courseId!),
    enabled: courseId !== undefined
  })

  // Ao sair do player, cartões e detalhes precisam refletir o novo progresso.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.courses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    },
    [queryClient, lessonId]
  )

  // Áudio com PDF escolhido: player pequeno. A mesma consulta do painel do PDF.
  const audioPdf = useQuery({ queryKey: ['audio-pdf', lessonId], queryFn: () => window.api.lessons.audioPdf(lessonId), enabled: lesson.data !== undefined && isAudioPath(lesson.data.relPath), staleTime: 0 })
  const notes = useQuery({ queryKey: queryKeys.notes(lessonId), queryFn: () => window.api.notes.list(lessonId) })
  const isVideo = lesson.data?.kind === 'video'
  const isPdf = lesson.data?.kind === 'document' && isPdfPath(lesson.data.relPath)
  const review = useQuery({
    queryKey: ['review', lessonId],
    queryFn: () => window.api.review.status(lessonId),
    enabled: lesson.data !== undefined && (lesson.data.kind !== 'document' || isPdf),
    staleTime: 0
  })
  const canReview = review.data !== undefined && review.data.ai && review.data.material !== 'none'
  const offerReview = canReview && review.data!.enabled

  const getTime = useCallback(() => (isVideo ? (videoRef.current?.currentTime ?? 0) : null), [isVideo])
  const getPage = useCallback(() => pdfRef.current?.page() ?? null, [])
  const openPage = useCallback((page: number, assetPath: string | null, focus?: string) => {
    if (assetPath) setReading({ relPath: assetPath, page, focus })
    else {
      pdfRef.current?.goTo(page)
      if (focus) pdfRef.current?.focus(focus)
      playerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [])

  const seek = useCallback((sec: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = sec
    video.play().catch(() => {})
    playerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  const patchLesson = (patch: Partial<LessonView['progress']>) =>
    queryClient.setQueryData<LessonView>(queryKeys.lesson(lessonId), (old) =>
      old ? { ...old, progress: { ...old.progress, ...patch } } : old
    )

  const setCompleted = useMutation({
    mutationFn: (value: boolean) => window.api.progress.setCompleted(lessonId, value),
    onMutate: (value) => {
      patchLesson({ completed: value })
      setOffer(value && offerReview)
    },
    onSuccess: () => courseId !== undefined && queryClient.invalidateQueries({ queryKey: queryKeys.course(courseId) }),
    onError: (error, value) => {
      patchLesson({ completed: !value })
      toast(errorMessage(error), 'error')
    }
  })

  const setFavorite = useMutation({
    mutationFn: (value: boolean) => window.api.lessons.setFavorite(lessonId, value),
    onMutate: (value) => patchLesson({ favorite: value }),
    onError: (error, value) => {
      patchLesson({ favorite: !value })
      toast(errorMessage(error), 'error')
    }
  })

  const next = lesson.data?.next
  const goNext = useCallback(() => next && navigate(`/lesson/${next.id}`), [next, navigate])

  // A janela flutuante passou para outra aula: a página vai junto (anotações e transcrição da aula certa).
  const followPip = useCallback((id: number) => navigate(`/lesson/${id}`), [navigate])

  const onEnded = () => {
    if (!lesson.data?.progress.completed) setCompleted.mutate(true)
    setOffer(offerReview)
    if (autoplay && next) setCountdown(offerReview ? NEXT_COUNTDOWN_WITH_REVIEW_SEC : NEXT_COUNTDOWN_SEC)
  }

  // PDF: chegar na última página conta como terminar a aula (como o fim do vídeo).
  const onPdfEnd = () => {
    if (lesson.data?.progress.completed) return
    setCompleted.mutate(true)
    setOffer(offerReview)
  }

  const openReview = () => {
    videoRef.current?.pause()
    setCountdown(null)
    setOffer(false)
    setReviewOpen(true)
  }
  const reviewCount = review.data?.count ?? 4
  const reviewLabel = review.data?.material === 'transcribe' ? 'Transcrever e revisar' : 'Revisar'

  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) {
      goNext()
      return
    }
    const timer = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(timer)
  }, [countdown, goNext])

  if (lesson.isPending) {
    return (
      <div className="grid h-full place-items-center text-muted">
        <Loader2 className="animate-spin" />
      </div>
    )
  }
  if (lesson.isError) return <p className="p-8 text-sm text-red-400">{errorMessage(lesson.error)}</p>

  const l = lesson.data
  const attachments = l.assets.filter((a) => a.kind === 'attachment')
  const readingAsset: LessonAssetView | undefined = reading ? attachments.find((a) => a.relPath === reading.relPath && isPdfPath(a.relPath)) : undefined

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_20rem] gap-5 p-5">
      <div className="min-w-0 overflow-y-auto">
        <Link to={`/courses/${l.course.id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft size={16} /> {l.course.title}
        </Link>

        <div ref={playerRef} className="relative">
          {l.kind === 'video' ? (
            <VideoPlayer
              key={`${l.id}:${l.url}`}
              lesson={l}
              videoRef={videoRef}
              startAt={startAt}
              compact={Boolean(audioPdf.data?.selected)}
              onEnded={onEnded}
              onNext={next ? goNext : undefined}
              onPipFollow={followPip}
            />
          ) : l.kind === 'text' ? (
            <TextLesson lessonId={l.id} />
          ) : isPdf ? (
            <PdfLesson
              lesson={l}
              initialPage={startAsset === null && startPage !== null ? startPage : Math.max(1, Math.round(l.progress.positionSec))}
              focus={startAsset === null ? startFocus : null}
              controllerRef={pdfRef}
              onReachEnd={onPdfEnd}
            />
          ) : (
            <DocumentLesson lesson={l} />
          )}

          {countdown !== null && next && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-black/80 text-white">
              <p className="text-sm text-white/70">Próxima aula em {countdown}…</p>
              <p className="max-w-md text-center text-lg font-medium">{next.title}</p>
              <div className="flex gap-2">
                {offerReview && (
                  <button type="button" onClick={openReview} className="inline-flex items-center gap-2 rounded-md bg-white/15 px-4 py-2 text-sm hover:bg-white/25">
                    <ListChecks size={16} /> {reviewLabel} ({reviewCount} perguntas)
                  </button>
                )}
                <button type="button" onClick={() => setCountdown(null)} className="rounded-md bg-white/15 px-4 py-2 text-sm hover:bg-white/25">
                  Cancelar
                </button>
                <button type="button" onClick={goNext} className="rounded-md bg-accent px-4 py-2 text-sm hover:brightness-110">
                  Assistir agora
                </button>
              </div>
            </div>
          )}
        </div>

        {isAudioPath(l.relPath) && <AudioPdfPanel lessonId={l.id} />}

        <div className="mt-4 flex flex-wrap items-start gap-3">
          <div className="min-w-64 flex-1">
            {l.moduleTitle && <p className="text-xs text-muted">{l.moduleTitle}</p>}
            <h1 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{l.title}</h1>
          </div>
          <div className="flex shrink-0 items-start gap-3">
            {canReview && (
              <button
                type="button"
                onClick={openReview}
                title={`${reviewCount} perguntas rápidas sobre o assunto da aula`}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm text-muted hover:bg-surface-2 hover:text-text"
              >
                <ListChecks size={16} className="text-accent" /> Revisão rápida
                {review.data?.saved?.correct != null && (
                  <span className="text-xs tabular-nums">
                    {review.data.saved.correct}/{review.data.saved.total}
                  </span>
                )}
              </button>
            )}
            <Link
              to={`/ai?lesson=${lessonId}`}
              title="Gerar flashcards, questões, resumo ou mapa mental desta aula"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm text-muted hover:bg-surface-2 hover:text-text"
            >
              <Sparkles size={16} className="text-accent" /> Gerar com IA
            </Link>
            <button
              type="button"
              onClick={() => setFavorite.mutate(!l.progress.favorite)}
              aria-pressed={l.progress.favorite}
              aria-label={l.progress.favorite ? 'Remover dos favoritos' : 'Favoritar'}
              className={`grid size-9 place-items-center rounded-md border border-border hover:bg-surface-2 ${
                l.progress.favorite ? 'text-warning' : 'text-muted'
              }`}
            >
              <Star size={18} fill={l.progress.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => setCompleted.mutate(!l.progress.completed)}
              aria-pressed={l.progress.completed}
              className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium ${
                l.progress.completed
                  ? 'border-success/40 bg-success/10 text-success'
                  : 'border-border text-text hover:bg-surface-2'
              }`}
            >
              <Check size={16} /> {l.progress.completed ? 'Concluída' : 'Concluir'}
            </button>
          </div>
        </div>

        {offer && canReview && !reviewOpen && (
          <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm">
            <ListChecks size={18} className="shrink-0 text-accent" />
            <p className="min-w-0 flex-1">
              Aula concluída. Que tal {reviewCount} perguntas rápidas sobre o assunto?
              {review.data?.material === 'transcribe' && <span className="text-muted"> A aula é transcrita antes.</span>}
            </p>
            <button type="button" onClick={() => setOffer(false)} className="rounded-md px-3 py-1.5 text-muted hover:text-text">
              Agora não
            </button>
            <button type="button" onClick={openReview} className="rounded-md bg-accent px-3 py-1.5 font-medium text-on-accent hover:brightness-110">
              {reviewLabel}
            </button>
          </div>
        )}

        <div className="mt-3 flex items-center gap-4 text-sm">
          {l.prev && (
            <Link to={`/lesson/${l.prev.id}`} className="inline-flex items-center gap-1 text-muted hover:text-text">
              <ChevronLeft size={16} /> Anterior
            </Link>
          )}
          {next && (
            <Link to={`/lesson/${next.id}`} className="inline-flex items-center gap-1 text-muted hover:text-text">
              Próxima <ChevronRight size={16} />
            </Link>
          )}
          {l.kind === 'video' && (
            <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-muted">
              <input
                type="checkbox"
                checked={autoplay}
                onChange={(e) => {
                  setAutoplay(e.target.checked)
                  playerPrefs.setAutoplay(e.target.checked)
                }}
                className="accent-[var(--accent)]"
              />
              Reproduzir a próxima automaticamente
            </label>
          )}
        </div>

        <section className="mt-6 rounded-xl border border-border bg-surface">
          <div role="tablist" className="flex gap-1 border-b border-border px-3 pt-2">
            {(
              [
                ['notes', `Anotações (${notes.data?.length ?? 0})`],
                ...(isVideo
                  ? [
                      ['readalong', 'Ler junto'],
                      ['translation', 'Tradução'],
                      ['transcript', 'Transcrição']
                    ]
                  : []),
                ...(isVideo || l.kind === 'text' || isPdf ? [['ai', 'Perguntar à IA']] : []),
                ...(attachments.length > 0 ? [['attachments', `Anexos (${attachments.length})`]] : [])
              ] as [typeof tab, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                  tab === value ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="p-3">
            {tab === 'translation' && isVideo ? (
              <TranslationPanel key={l.id} lessonId={l.id} title={l.title} />
            ) : tab === 'readalong' && isVideo ? (
              <ReadAlongPanel key={l.id} lessonId={l.id} title={l.title} videoRef={videoRef} />
            ) : tab === 'transcript' && isVideo ? (
              <TranscriptPanel lessonId={l.id} getTime={getTime} onSeek={seek} />
            ) : tab === 'ai' ? (
              <LessonChat
                key={l.id}
                lessonId={l.id}
                getTime={getTime}
                onSeek={isVideo ? seek : undefined}
                onOpenTranscript={isVideo ? () => setTab('transcript') : undefined}
                getPage={isPdf ? getPage : undefined}
                onOpenPage={isPdf ? (page) => openPage(page, null) : undefined}
              />
            ) : tab === 'notes' || attachments.length === 0 ? (
              <NotesPanel
                lessonId={l.id}
                lessonTitle={l.title}
                course={l.course}
                notes={notes.data ?? []}
                loading={notes.isPending}
                getTime={getTime}
                onSeek={isVideo ? seek : undefined}
                getPage={isPdf ? getPage : undefined}
                onOpenPage={openPage}
              />
            ) : (
              <ul className="space-y-1">
                {attachments.map((a) => (
                  <li key={a.id} className="flex items-center gap-1">
                    {isPdfPath(a.relPath) ? (
                      <button
                        type="button"
                        onClick={() => setReading({ relPath: a.relPath, page: null })}
                        title="Ler no app, com grifos e anotações"
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                      >
                        <BookOpen size={14} className="shrink-0 text-accent" />
                        <span className="truncate">{a.name}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => window.api.files.openAsset(a.id).catch((e) => toast(errorMessage(e), 'error'))}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                      >
                        <ExternalLink size={14} className="shrink-0 text-muted" />
                        <span className="truncate">{a.name}</span>
                      </button>
                    )}
                    {isPdfPath(a.relPath) && (
                      <button
                        type="button"
                        onClick={() => window.api.files.openAsset(a.id).catch((e) => toast(errorMessage(e), 'error'))}
                        aria-label={`Abrir ${a.name} no aplicativo do sistema`}
                        title="Abrir no aplicativo do sistema"
                        className="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-surface-2 hover:text-text"
                      >
                        <ExternalLink size={14} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {readingAsset && (
        <PdfAttachmentDialog
          key={`${readingAsset.relPath}:${reading?.page}:${reading?.focus}`}
          lessonId={l.id}
          asset={readingAsset}
          page={reading?.page ?? null}
          focus={reading?.focus}
          onClose={() => setReading(null)}
        />
      )}

      {reviewOpen && (
        <ReviewDialog
          open
          lessonId={l.id}
          courseId={l.course.id}
          onClose={() => setReviewOpen(false)}
          nextTitle={next?.title}
          onNext={next ? goNext : undefined}
        />
      )}

      {course.data ? (
        <LessonSidebar course={course.data} currentId={l.id} />
      ) : (
        <div className="rounded-xl border border-border bg-surface" />
      )}
    </div>
  )
}
