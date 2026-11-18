import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CourseSummary } from '@shared/course'
import { errorMessage, queryKeys } from './api'
import { useToast } from '../components/Toast'

/** Trocar ou remover a capa personalizada de um curso. */
export function useCourseCover() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.courses })
  const pick = useMutation({
    mutationFn: (course: CourseSummary) => window.api.courses.pickCover(course.id),
    onSuccess: async (changed) => {
      if (!changed) return
      await refresh()
      toast('Capa atualizada')
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const clear = useMutation({
    mutationFn: (course: CourseSummary) => window.api.courses.removeCover(course.id),
    onSuccess: async () => {
      await refresh()
      toast('Capa removida')
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  return { pick: (c: CourseSummary) => pick.mutate(c), clear: (c: CourseSummary) => clear.mutate(c) }
}
