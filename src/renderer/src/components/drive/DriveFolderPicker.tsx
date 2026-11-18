import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Folder, Loader2 } from 'lucide-react'
import type { DriveRoot } from '@shared/drive'
import { errorMessage } from '../../lib/api'
import { Modal } from '../Modal'
import { Button } from '../Button'
import { Segmented } from '../Field'

interface Crumb {
  id: string
  name: string
}

/** Navega pelas pastas do Google Drive (Meu Drive ou Compartilhados comigo) e devolve a pasta escolhida. */
export function DriveFolderPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string, name: string) => void }) {
  const [root, setRoot] = useState<DriveRoot>('mine')
  const [trail, setTrail] = useState<Crumb[]>([])
  const current = trail[trail.length - 1] ?? null

  const folders = useQuery({
    queryKey: ['drive-folders', root, current?.id ?? null],
    queryFn: () => window.api.drive.folders(current?.id ?? null, root),
    enabled: open,
    staleTime: 30_000
  })

  const close = () => {
    setTrail([])
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Escolher pasta do Google Drive"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancelar
          </Button>
          <Button
            disabled={!current}
            onClick={() => {
              if (!current) return
              onPick(current.id, current.name)
              setTrail([])
            }}
          >
            Usar esta pasta
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Segmented
          label="Onde procurar"
          value={root}
          options={[
            { value: 'mine', label: 'Meu Drive' },
            { value: 'shared', label: 'Compartilhados comigo' }
          ]}
          onChange={(value) => {
            setRoot(value)
            setTrail([])
          }}
        />
        <nav aria-label="Caminho" className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" className="text-accent hover:underline" onClick={() => setTrail([])}>
            {root === 'mine' ? 'Meu Drive' : 'Compartilhados'}
          </button>
          {trail.map((crumb, i) => (
            <span key={crumb.id} className="flex items-center gap-1">
              <ChevronRight size={12} className="text-muted" />
              <button type="button" className="hover:underline" onClick={() => setTrail(trail.slice(0, i + 1))}>
                {crumb.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="max-h-72 overflow-y-auto rounded-md border border-border">
          {folders.isPending && (
            <p className="flex items-center gap-2 p-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" /> Lendo o Drive…
            </p>
          )}
          {folders.isError && <p className="p-3 text-sm text-red-400">{errorMessage(folders.error)}</p>}
          {folders.data?.length === 0 && <p className="p-3 text-sm text-muted">Nenhuma subpasta aqui.</p>}
          <ul>
            {folders.data?.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setTrail([...trail, { id: f.id, name: f.name }])}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2"
                >
                  <Folder size={16} className="shrink-0 text-muted" />
                  <span className="truncate">{f.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-muted">
          {current ? `Pasta escolhida: ${current.name}` : 'Entre na pasta do curso e use “Usar esta pasta”.'}
        </p>
      </div>
    </Modal>
  )
}
