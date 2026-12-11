import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CourseSummary } from '@shared/course'
import { errorMessage } from '../lib/api'
import { deleteCourseSyncNotice } from '@shared/syncNotices'
import { ConfirmDialog } from './ConfirmDialog'
import { useToast } from './Toast'

/** Confirmação de "Excluir curso", usada nas telas Início e Cursos. */
export function DeleteCourseDialog({ course, onClose }: { course: CourseSummary | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  // Mesma chave do painel de sincronização: reaproveita o cache.
  const sync = useQuery({ queryKey: ['drive', 'sync'], queryFn: () => window.api.sync.status(), enabled: course !== null })
  const syncNotice = deleteCourseSyncNotice(course?.rootPath, sync.data?.enabled === true)
  const remove = useMutation({
    mutationFn: (id: number) => window.api.courses.delete(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      toast(`“${course?.title}” excluído`)
      onClose()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  return (
    <ConfirmDialog
      open={course !== null}
      title="Excluir curso"
      confirmLabel="Excluir"
      busy={remove.isPending}
      onClose={onClose}
      onConfirm={() => course && remove.mutate(course.id)}
    >
      <p>
        Excluir <strong className="text-text">“{course?.title}”</strong> da biblioteca? O progresso e as anotações
        deste curso serão apagados.
      </p>
      <p className="mt-2">Os arquivos no seu computador (ou no Drive) não são tocados.</p>
      {syncNotice && (
        <p role="note" className="mt-2 text-warning">
          {syncNotice}
        </p>
      )}
    </ConfirmDialog>
  )
}
