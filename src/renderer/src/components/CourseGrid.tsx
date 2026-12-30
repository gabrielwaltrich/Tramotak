import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { GripVertical } from 'lucide-react'
import type { CourseSummary } from '@shared/course'
import { errorMessage, queryKeys } from '../lib/api'
import { useToast } from './Toast'

/** Na ordem escolhida; curso ainda não posicionado (recém-importado) vai para o começo. */
export const byPosition = (courses: CourseSummary[]) => [...courses].sort((a, b) => (a.position ?? -1) - (b.position ?? -1))

/**
 * Cartões que se reorganizam arrastando pela alça (ou com as setas). A ordem é uma só, de todos os cursos: `order`
 * é como ela está agora, mesmo que a grade mostre só alguns.
 */
export function CourseGrid({ courses, order, sortable = true, className, card, onMoved }: {
  courses: CourseSummary[]
  order: CourseSummary[]
  sortable?: boolean
  className: string
  card: (course: CourseSummary, handle: ReactNode) => ReactNode
  onMoved?: () => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [dragging, setDragging] = useState<number | null>(null)
  /** Onde o curso cairia: antes ou depois de outro. */
  const [target, setTarget] = useState<{ id: number; after: boolean } | null>(null)

  const move = async (from: number, to: number, after: boolean) => {
    if (from === to) return
    const ids = order.map((c) => c.id).filter((id) => id !== from)
    const at = ids.indexOf(to)
    if (at < 0) return
    ids.splice(at + (after ? 1 : 0), 0, from)
    queryClient.setQueryData<CourseSummary[]>(queryKeys.courses, (all) => all?.map((c) => ({ ...c, position: ids.indexOf(c.id) })))
    localStorage.setItem('courses.sort', 'manual')
    onMoved?.()
    try {
      await window.api.courses.setOrder(ids)
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }

  const stop = () => {
    setDragging(null)
    setTarget(null)
  }

  return (
    <div className={className}>
      {courses.map((course, i) => (
        <div
          key={course.id}
          className={`relative grid ${dragging === course.id ? 'opacity-50' : ''}`}
          onDragOver={(e) => {
            if (dragging === null || dragging === course.id) return setTarget(null)
            e.preventDefault()
            const box = e.currentTarget.getBoundingClientRect()
            const after = e.clientX > box.left + box.width / 2
            setTarget((t) => (t?.id === course.id && t.after === after ? t : { id: course.id, after }))
          }}
          onDrop={(e) => {
            e.preventDefault()
            if (dragging !== null && target) void move(dragging, target.id, target.after)
            stop()
          }}
        >
          {target?.id === course.id && (
            <div data-testid="drop-line" className={`pointer-events-none absolute inset-y-0 z-20 w-1 rounded-full bg-accent ${target.after ? '-right-2.5' : '-left-2.5'}`} />
          )}
          {card(
            course,
            sortable && courses.length > 1 && (
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  setDragging(course.id)
                  e.dataTransfer.effectAllowed = 'move'
                  const article = e.currentTarget.closest('article')
                  if (article) e.dataTransfer.setDragImage(article, 20, 20)
                }}
                onDragEnd={stop}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0
                  if (!step) return
                  e.preventDefault()
                  const other = courses[i + step]
                  if (other) void move(course.id, other.id, step > 0)
                }}
                aria-label={`Mover ${course.title}`}
                title="Arraste para organizar (ou use as setas)"
                className="absolute top-2 left-2 z-10 grid size-7 cursor-grab place-items-center rounded-full bg-black/60 text-white hover:bg-black/85"
              >
                <GripVertical size={15} />
              </button>
            )
          )}
        </div>
      ))}
    </div>
  )
}
