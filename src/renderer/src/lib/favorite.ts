import { useQueryClient } from '@tanstack/react-query'
import type { CourseSummary } from '@shared/course'
import { useToast } from '../components/Toast'
import { errorMessage, queryKeys } from './api'

export function useFavorite() {
  const queryClient = useQueryClient()
  const toast = useToast()
  return async (course: CourseSummary) => {
    try {
      await window.api.courses.setFavorite(course.id, !course.favorite)
      await queryClient.invalidateQueries({ queryKey: queryKeys.courses })
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }
}
