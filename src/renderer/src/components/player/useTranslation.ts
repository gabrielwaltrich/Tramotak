import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AiProvider } from '@shared/ai'
import { errorMessage } from '../../lib/api'
import { useToast } from '../Toast'

/** Frases da aula e a tradução pela IA: usadas pelo "Ler junto" e pela legenda em português do player. */
export function useTranslation(lessonId: number) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const data = useQuery({ queryKey: ['read-along', lessonId], queryFn: () => window.api.lessons.readAlong(lessonId), staleTime: 0 })
  // As traduções seguem a ordem das frases: mudou o texto, busca de novo.
  const translationKey = ['read-along-translations', lessonId, data.dataUpdatedAt]
  const translations = useQuery({ queryKey: translationKey, queryFn: () => window.api.lessons.translations(lessonId), enabled: data.isSuccess, staleTime: 0 })
  const translate = useMutation({
    mutationKey: ['translate', lessonId],
    mutationFn: ({ redo, provider }: { redo: boolean; provider?: AiProvider }) => window.api.lessons.translate(lessonId, redo, provider),
    onSuccess: (list) => queryClient.setQueryData(translationKey, list),
    onError: (error) => toast(errorMessage(error), 'error')
  })
  // O andamento vem do processo principal: continua aparecendo depois de trocar de guia e voltar.
  const progress = useQuery({
    queryKey: ['translation-progress', lessonId],
    queryFn: () => window.api.lessons.translationProgress(lessonId),
    staleTime: 0,
    refetchInterval: (query) => (translate.isPending || query.state.data ? 500 : false)
  })
  const running = translate.isPending || Boolean(progress.data)
  const percent = progress.data?.total ? Math.round((progress.data.done / progress.data.total) * 100) : 0
  // Cada lote pronto (e o fim) traz as frases novas para a tela.
  const done = progress.data?.done
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ['read-along-translations', lessonId] })
  }, [done, lessonId, queryClient])

  return { data, translations, translate, progress: progress.data, running, percent }
}
