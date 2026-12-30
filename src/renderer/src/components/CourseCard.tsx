import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { MoreVertical, Pencil, RefreshCw, Trash2, FolderInput, ImagePlus, ImageOff, X, Star } from 'lucide-react'
import type { CourseSummary } from '@shared/course'
import { formatDuration, percent, plural } from '@shared/format'
import { mediaUrl } from '@shared/media'
import { Menu } from './Menu'

/** Cor estável por curso, para a capa gerada. */
function hue(title: string): number {
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

function initials(title: string): string {
  return title
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

export function CourseCard({ course, onEdit, onRevalidate, onRelocate, onDelete, onPickCover, onRemoveCover, onToggleFavorite, handle, revalidating = false }: {
  course: CourseSummary
  onEdit?: () => void
  onRevalidate?: () => void
  /** Apontar para outra pasta (curso movido ou restaurado em outro computador). */
  onRelocate?: () => void
  onDelete?: () => void
  /** Escolher uma imagem de capa / voltar para a capa gerada. */
  onPickCover?: () => void
  onRemoveCover?: () => void
  onToggleFavorite?: () => void
  /** Alça de arrastar, no canto oposto ao de remover. */
  handle?: ReactNode
  revalidating?: boolean
}) {
  const navigate = useNavigate()
  const progress = percent(course.completedCount, course.lessonCount)
  const started = course.completedCount > 0 || course.lastOpenedAt !== null
  const h = hue(course.title)
  const meta = [
    course.durationSec > 0 ? formatDuration(course.durationSec) : plural(course.lessonCount, 'aula'),
    `${progress}%`
  ].join(' · ')

  const open = () => navigate(`/courses/${course.id}`)
  const resume = () => navigate(course.resumeLessonId !== null ? `/lesson/${course.resumeLessonId}` : `/courses/${course.id}`)

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:border-accent/50">
      {onDelete && (
        // Atalho visível para remover; abre a mesma confirmação do menu (os arquivos do curso não são apagados).
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remover ${course.title}`}
          title="Remover curso"
          className="absolute top-2 right-2 z-10 grid size-7 place-items-center rounded-full bg-black/60 text-white opacity-0 transition hover:bg-black/85 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <X size={15} />
        </button>
      )}
      {handle}
      {/* A capa só repete o botão do título logo abaixo: fora do teclado e dos leitores de tela para não ter dois "Abrir". */}
      <button type="button" onClick={open} className="text-left" tabIndex={-1} aria-hidden="true">
        {course.coverVersion !== null ? (
          <img src={mediaUrl.cover(course.id, course.coverVersion)} alt="" className="aspect-video w-full object-cover" loading="lazy" />
        ) : (
          <div
            className="grid aspect-video place-items-center text-3xl font-semibold text-white/90"
            style={{ background: `linear-gradient(135deg, hsl(${h} 55% 38%), hsl(${(h + 40) % 360} 60% 22%))` }}
          >
            {initials(course.title)}
          </div>
        )}
      </button>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-2">
          <button type="button" onClick={open} className="min-w-0 flex-1 text-left">
            <h3 className="line-clamp-2 font-medium leading-snug" title={course.title}>
              {course.title}
            </h3>
            <p className="mt-0.5 text-xs text-muted">{meta}</p>
          </button>
          {onToggleFavorite && (
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-pressed={course.favorite}
              aria-label={`Favoritar ${course.title}`}
              title={course.favorite ? 'Tirar dos favoritos' : 'Favoritar: aparece no Início'}
              className={`rounded p-1 hover:bg-surface-2 ${course.favorite ? 'text-amber-400' : 'text-muted'}`}
            >
              <Star size={16} fill={course.favorite ? 'currentColor' : 'none'} />
            </button>
          )}
          {(onEdit || onRevalidate || onDelete || onPickCover) && (
            <Menu
              label={`Ações de ${course.title}`}
              trigger={<MoreVertical size={16} />}
              items={[
                ...(onEdit ? [{ label: 'Editar', icon: <Pencil size={14} />, onSelect: onEdit }] : []),
                ...(onPickCover
                  ? [{ label: course.coverVersion !== null ? 'Trocar capa…' : 'Escolher capa…', icon: <ImagePlus size={14} />, onSelect: onPickCover }]
                  : []),
                ...(onRemoveCover && course.coverVersion !== null
                  ? [{ label: 'Remover capa', icon: <ImageOff size={14} />, onSelect: onRemoveCover }]
                  : []),
                ...(onRevalidate
                  ? [{ label: 'Revalidar pasta', icon: <RefreshCw size={14} />, onSelect: onRevalidate, disabled: revalidating }]
                  : []),
                ...(onRelocate
                  ? [{ label: 'Trocar pasta…', icon: <FolderInput size={14} />, onSelect: onRelocate, disabled: revalidating }]
                  : []),
                ...(onDelete ? [{ label: 'Excluir', icon: <Trash2 size={14} />, onSelect: onDelete, danger: true }] : [])
              ]}
            />
          )}
        </div>

        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-label="Progresso do curso"
          aria-valuetext={`${progress}% concluído`}
          className="h-1.5 overflow-hidden rounded-full bg-surface-2"
        >
          <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
        </div>

        <button
          type="button"
          onClick={resume}
          className="mt-auto flex h-8 items-center justify-center gap-2 rounded-md bg-accent-soft text-sm font-medium text-accent hover:brightness-125"
        >
          {revalidating ? <RefreshCw size={14} className="animate-spin" /> : null}
          {revalidating ? 'Revalidando…' : started ? 'Continuar' : 'Começar'}
        </button>
      </div>
    </article>
  )
}
