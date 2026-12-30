import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { CourseSummary, ScannedModule, Structure } from '@shared/course'
import { plural } from '@shared/format'
import { errorMessage, queryKeys } from '../lib/api'
import { Button } from './Button'
import { Segmented } from './Field'
import { Modal } from './Modal'
import { useToast } from './Toast'

const OPTIONS: { value: Structure; label: string }[] = [
  { value: 'modules', label: 'Módulos > Aulas' },
  { value: 'submodules', label: 'Módulos > Submódulos > Aulas' },
  { value: 'auto', label: 'Automático' },
  { value: 'flat', label: 'Arquivos na raiz' }
]

function Tree({ modules }: { modules: ScannedModule[] }) {
  return (
    <ul className="space-y-0.5 pl-3">
      {modules.map((m) => (
        <li key={m.relPath}>
          {m.title} <span className="text-xs text-muted">· {plural(m.lessons.length, 'aula')}</span>
          {m.children.length > 0 && <Tree modules={m.children} />}
        </li>
      ))}
    </ul>
  )
}

/** Monta de novo os módulos de um curso já importado, conforme as pastas, sem perder progresso nem anotações. */
export function ReorganizeDialog({ course, onClose }: { course: Pick<CourseSummary, 'id' | 'rootPath'>; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [structure, setStructure] = useState<Structure>('submodules')
  const preview = useQuery({
    queryKey: ['reorganize', course.id, structure],
    queryFn: () => window.api.scanner.preview({ path: course.rootPath, structure, numbering: 'none' }),
    staleTime: 0
  })
  const apply = useMutation({
    mutationFn: () => window.api.courses.revalidate(course.id, structure),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.courses })
      toast('Pastas reorganizadas')
      onClose()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const scan = preview.data?.scan

  return (
    <Modal
      open
      onClose={onClose}
      title="Organizar pastas"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => apply.mutate()} disabled={!scan || apply.isPending}>
            {apply.isPending && <Loader2 size={16} className="animate-spin" />} Reorganizar
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-xs text-muted">Os arquivos não são movidos. O progresso e as anotações continuam nas mesmas aulas.</p>
        <Segmented label="Estrutura das pastas" value={structure} options={OPTIONS} onChange={setStructure} />
        <p className="text-xs text-muted">“Módulos &gt; Submódulos &gt; Aulas” segue as pastas do computador: cada pasta com aulas fica separada.</p>
        {preview.isPending && <Loader2 className="animate-spin text-muted" />}
        {preview.isError && <p className="text-red-400">{errorMessage(preview.error)}</p>}
        {scan && (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-border p-2" aria-label="Prévia da organização" role="group">
            <p className="mb-1 text-xs text-muted">
              {plural(scan.modules.length, 'módulo')} · {plural(scan.stats.lessons, 'aula')}
              {scan.lessons.length > 0 && ` · ${plural(scan.lessons.length, 'aula solta', 'aulas soltas')}`}
            </p>
            <Tree modules={scan.modules} />
          </div>
        )}
      </div>
    </Modal>
  )
}
