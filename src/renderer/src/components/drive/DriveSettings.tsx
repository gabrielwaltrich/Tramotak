import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Cloud, CloudUpload, Loader2, LogOut, RefreshCw, RotateCcw, Smartphone, Trash2 } from 'lucide-react'
import type { BackupInfo } from '@shared/backup'
import type { DriveBackupEntry } from '@shared/drive'
import { formatBytes, plural } from '@shared/format'
import { errorMessage } from '../../lib/api'
import { Button } from '../Button'
import { Label, TextInput } from '../Field'
import { ConfirmDialog } from '../ConfirmDialog'
import { Modal } from '../Modal'
import { FIRST_SYNC_NOTICE, SYNC_DESCRIPTION } from '@shared/syncNotices'
import { useToast } from '../Toast'

const dateTime = (sec: number) => new Date(sec * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const KEYS = { status: ['drive', 'status'], backup: ['drive', 'backup'], list: ['drive', 'backups'], sync: ['drive', 'sync'] } as const

function Credentials({ onSaved }: { onSaved: () => void }) {
  const [id, setId] = useState('')
  const [secret, setSecret] = useState('')
  const toast = useToast()
  const save = useMutation({
    mutationFn: () => window.api.drive.setCredentials(id, secret),
    onSuccess: () => {
      setId('')
      setSecret('')
      onSaved()
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <p className="text-sm text-muted">
        O Tramotak usa o <strong className="text-text">seu próprio</strong> projeto no Google Cloud (grátis), então nada passa por servidores
        de terceiros. O passo a passo para criar o Client ID está em <code className="text-text">docs/GOOGLE-DRIVE.md</code>.
      </p>
      <div>
        <Label htmlFor="g-id">Client ID</Label>
        <TextInput id="g-id" value={id} onChange={(e) => setId(e.target.value)} placeholder="123456-abc.apps.googleusercontent.com" autoComplete="off" />
      </div>
      <div>
        <Label htmlFor="g-secret">Client secret</Label>
        <TextInput id="g-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" />
      </div>
      <Button type="submit" disabled={!id.trim() || !secret.trim() || save.isPending}>
        Salvar credenciais
      </Button>
    </form>
  )
}

function RestoreDialog({ entry, onClose }: { entry: DriveBackupEntry | null; onClose: () => void }) {
  const toast = useToast()
  const info = useQuery<BackupInfo>({
    queryKey: ['drive', 'inspect', entry?.id],
    queryFn: () => window.api.drive.backupInspect(entry!.id),
    enabled: entry !== null,
    gcTime: 0,
    retry: false
  })
  const restore = useMutation({
    mutationFn: () => window.api.drive.backupRestore(entry!.id),
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const c = info.data?.counts
  return (
    <Modal
      open={entry !== null}
      onClose={onClose}
      title="Restaurar do Google Drive"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={restore.isPending} data-autofocus>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => restore.mutate()} disabled={!info.data || restore.isPending || restore.isSuccess}>
            {restore.isPending || restore.isSuccess ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />} Restaurar e reiniciar
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          Backup de <strong>{entry && dateTime(entry.modifiedAt)}</strong>. Os dados atuais serão substituídos (uma cópia deles fica guardada antes).
        </p>
        {info.isPending && (
          <p className="flex items-center gap-2 text-muted">
            <Loader2 size={14} className="animate-spin" /> Baixando para conferir…
          </p>
        )}
        {info.isError && <p className="text-red-400">{errorMessage(info.error)}</p>}
        {c && (
          <p className="rounded-lg border border-border bg-bg/50 p-3 text-xs">
            {[plural(c.courses, 'curso'), plural(c.lessons, 'aula'), plural(c.notes, 'anotação', 'anotações'), plural(c.cards, 'carta')].join(' · ')}
          </p>
        )}
        {restore.data?.relaunch === false && <p className="text-warning">O app vai fechar. Abra o Tramotak de novo para concluir.</p>}
      </div>
    </Modal>
  )
}

function SyncPanel() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const status = useQuery({ queryKey: KEYS.sync, queryFn: () => window.api.sync.status(), refetchInterval: 15_000 })
  const [nickname, setNickname] = useState<string | null>(null)
  const [confirmEnable, setConfirmEnable] = useState(false)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEYS.sync })
  const onError = (error: unknown) => toast(errorMessage(error), 'error')
  const toggle = useMutation({ mutationFn: (on: boolean) => window.api.sync.setEnabled(on), onSuccess: refresh, onError })
  const now = useMutation({ mutationFn: () => window.api.sync.now(), onSuccess: refresh, onError })
  const rename = useMutation({ mutationFn: (name: string) => window.api.sync.setNickname(name), onSuccess: () => { setNickname(null); refresh() }, onError })
  const s = status.data
  if (!s) return null
  return (
    <div className="border-t border-border pt-5">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1" checked={s.enabled} disabled={toggle.isPending}
          onChange={(e) => (e.target.checked ? setConfirmEnable(true) : toggle.mutate(false))}
        />
        <span>
          <span className="flex items-center gap-2 font-medium">
            <Smartphone size={14} /> Sincronizar com outros dispositivos (celular Android)
          </span>
          <span className="block text-muted">{SYNC_DESCRIPTION}</span>
        </span>
      </label>
      {s.enabled && (
        <div className="mt-3 space-y-3 pl-7">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label htmlFor="sync-name">Nome deste dispositivo</Label>
              <TextInput id="sync-name" value={nickname ?? s.nickname} onChange={(e) => setNickname(e.target.value)} className="w-56" />
            </div>
            {nickname !== null && nickname.trim() !== s.nickname && (
              <Button variant="ghost" onClick={() => rename.mutate(nickname)} disabled={rename.isPending}>Salvar nome</Button>
            )}
            <Button variant="ghost" onClick={() => now.mutate()} disabled={now.isPending || toggle.isPending}>
              {now.isPending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} Sincronizar agora
            </Button>
          </div>
          <p role="status" className="text-sm text-muted">
            {s.lastAt ? `Última sincronização: ${dateTime(s.lastAt)}` : 'Ainda não sincronizou.'}
            {s.pending > 0 && ` · ${s.pending} mudança${s.pending > 1 ? 's' : ''} para enviar`}
          </p>
          {s.error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-warning">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {s.error}
            </p>
          )}
          {s.tooNew.length > 0 && <p role="alert" className="text-sm text-warning">Atualize o Tramotak: {s.tooNew.join(', ')} usa uma versão mais nova da sincronização.</p>}
          {s.waiting > 0 && (
            <p role="status" className="text-sm text-muted">
              {s.waiting} item{s.waiting > 1 ? 's' : ''} de outro dispositivo espera{s.waiting > 1 ? 'm' : ''} o curso correspondente ser importado aqui.
            </p>
          )}
          <p role="status" className="text-sm text-muted">
            {s.devices.length > 0 ? `Outros dispositivos: ${s.devices.map((d) => d.nickname || d.deviceId.slice(0, 8)).join(', ')}` : 'Nenhum outro dispositivo apareceu ainda.'}
          </p>
        </div>
      )}
      <ConfirmDialog
        open={confirmEnable}
        title="Ligar a sincronização?"
        confirmLabel="Ligar e sincronizar"
        busy={toggle.isPending}
        onClose={() => setConfirmEnable(false)}
        onConfirm={() => toggle.mutate(true, { onSettled: () => setConfirmEnable(false) })}
      >
        <p>{FIRST_SYNC_NOTICE}</p>
      </ConfirmDialog>
    </div>
  )
}

export function DriveSettings() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [restoring, setRestoring] = useState<DriveBackupEntry | null>(null)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['drive'] })

  const status = useQuery({ queryKey: KEYS.status, queryFn: () => window.api.drive.status() })
  const connected = status.data?.connected === true
  const backup = useQuery({ queryKey: KEYS.backup, queryFn: () => window.api.drive.backupStatus(), enabled: connected })
  const list = useQuery({ queryKey: KEYS.list, queryFn: () => window.api.drive.backupList(), enabled: connected && backup.data?.enabled === true, retry: false })

  const onError = (error: unknown) => toast(errorMessage(error), 'error')
  const connect = useMutation({ mutationFn: () => window.api.drive.connect(), onSuccess: refresh, onError })
  const disconnect = useMutation({ mutationFn: () => window.api.drive.disconnect(), onSuccess: refresh, onError })
  const toggle = useMutation({ mutationFn: (enabled: boolean) => window.api.drive.backupSetEnabled(enabled), onSuccess: refresh, onError })
  const now = useMutation({
    mutationFn: () => window.api.drive.backupNow(),
    onSuccess: (s) => {
      refresh()
      if (s.error) toast(s.error, 'error')
      else toast('Backup enviado ao Google Drive')
    },
    onError
  })
  const clearCache = useMutation({ mutationFn: () => window.api.drive.clearCache(), onSuccess: () => toast('Cópias locais do Drive apagadas'), onError })

  if (!status.data) return null
  const s = status.data
  const b = backup.data

  return (
    <div className="space-y-5">
      {!s.configured && <Credentials onSaved={refresh} />}

      {s.configured && !connected && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Credenciais salvas. Conecte a sua conta para usar o backup e os cursos do Drive.</p>
          <Button onClick={() => connect.mutate()} disabled={connect.isPending}>
            {connect.isPending ? <Loader2 size={16} className="animate-spin" /> : <Cloud size={16} />} Conectar ao Google Drive
          </Button>
          {connect.isPending && <p className="text-xs text-muted">Termine a autorização no navegador que abriu…</p>}
        </div>
      )}

      {connected && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-sm">
              <Cloud size={16} className="text-accent" /> Conectado como <strong className="select-text">{s.account ?? 'conta do Google'}</strong>
            </span>
            <Button variant="ghost" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
              <LogOut size={16} /> Desconectar
            </Button>
          </div>

          <div className="border-t border-border pt-5">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={b?.enabled === true} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
              <span>
                <span className="font-medium">Backup automático no Google Drive</span>
                <span className="block text-muted">
                  Um por dia e um ao fechar o app, na pasta “Tramotak Backups” do seu Drive (os 7 mais recentes ficam).
                </span>
              </span>
            </label>
            {b?.enabled && (
              <div className="mt-3 space-y-3 pl-7">
                <p className="text-sm text-muted">{b.lastAt ? `Último envio: ${dateTime(b.lastAt)}` : 'Nenhum envio ainda.'}</p>
                {b.error && (
                  <p className="flex items-start gap-2 text-sm text-warning">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {b.error}
                  </p>
                )}
                <Button variant="ghost" onClick={() => now.mutate()} disabled={now.isPending}>
                  {now.isPending ? <Loader2 size={16} className="animate-spin" /> : <CloudUpload size={16} />} Enviar backup agora
                </Button>
                {list.data && list.data.length > 0 && (
                  <ul className="divide-y divide-border rounded-md border border-border text-sm">
                    {list.data.map((entry) => (
                      <li key={entry.id} className="flex items-center gap-3 px-3 py-2">
                        <span className="min-w-0 flex-1 truncate">{dateTime(entry.modifiedAt)}</span>
                        <span className="text-xs text-muted">{formatBytes(entry.bytes)}</span>
                        <Button variant="ghost" onClick={() => setRestoring(entry)}>
                          <RotateCcw size={14} /> Restaurar
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {list.isError && <p className="text-sm text-warning">{errorMessage(list.error)}</p>}
              </div>
            )}
          </div>

          <SyncPanel />

          <div className="border-t border-border pt-5">
            <p className="mb-2 text-sm text-muted">
              Cursos do Drive: vídeos tocam direto da nuvem; PDFs, legendas e anexos são baixados na primeira vez que você abre.
            </p>
            <Button variant="ghost" onClick={() => clearCache.mutate()} disabled={clearCache.isPending}>
              <Trash2 size={16} /> Apagar cópias locais
            </Button>
          </div>
        </>
      )}

      {s.configured && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Trocar credenciais</summary>
          <div className="mt-3">
            <Credentials onSaved={refresh} />
          </div>
        </details>
      )}
      <RestoreDialog entry={restoring} onClose={() => setRestoring(null)} />
    </div>
  )
}
