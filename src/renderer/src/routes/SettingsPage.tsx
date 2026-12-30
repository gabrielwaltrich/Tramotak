import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderOpen } from 'lucide-react'
import { errorMessage, queryKeys } from '../lib/api'
import { PageHeader } from '../components/PageHeader'
import { Button } from '../components/Button'
import { GOAL_MAX, GOAL_MIN } from '../components/GoalCard'
import { useToast } from '../components/Toast'
import { MediaSettings } from '../components/media/MediaSettings'
import { AiSettings } from '../components/ai/AiSettings'
import { BackupSettings } from '../components/backup/BackupSettings'
import { DriveSettings } from '../components/drive/DriveSettings'
import { PackageSettings } from '../components/backup/PackageSettings'
import { AppearanceSettings } from '../components/AppearanceSettings'
import { Toggle } from '../components/SettingControls'
import { SubtitleSettings } from '../components/SubtitleSettings'
import { UpdateSettings } from '../components/UpdateSettings'
import { PipSettings } from '../components/player/PipSettings'
import { ReviewSettings } from '../components/review/ReviewSettings'
import { PomodoroSettings } from '../components/pomodoro/PomodoroSettings'
import { IntroSettings } from '../components/onboarding/IntroSettings'

const GOAL_PRESETS = [15, 30, 60, 90, 120]

/** 45 → "45 min", 60 → "1h", 90 → "1h30". */
function formatGoal(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)}h${rest ? String(rest).padStart(2, '0') : ''}`
}

function Section({ id, title, description, children }: { id?: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function GoalSetting({ current }: { current: number }) {
  const [draft, setDraft] = useState(String(current))
  const queryClient = useQueryClient()
  const toast = useToast()

  const save = useMutation({
    mutationFn: (minutes: number) => window.api.settings.update({ dailyGoalMinutes: minutes }),
    onSuccess: async (settings) => {
      setDraft(String(settings.dailyGoalMinutes))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
      ])
      toast(`Meta diária: ${settings.dailyGoalMinutes} min`)
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })

  const dirty = Number(draft) !== current

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {GOAL_PRESETS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => save.mutate(m)}
            aria-pressed={current === m}
            className={`rounded-md border px-3 py-1.5 text-sm ${
              current === m ? 'border-accent bg-accent-soft text-accent' : 'border-border text-muted hover:text-text'
            }`}
          >
            {formatGoal(m)}
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(Number(draft))
        }}
      >
        <label htmlFor="goal" className="text-sm text-muted">
          Ou digite:
        </label>
        <input
          id="goal"
          type="number"
          min={GOAL_MIN}
          max={GOAL_MAX}
          step={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="h-9 w-24 rounded-md border border-border bg-bg px-3 text-sm tabular-nums select-text focus:border-accent focus:outline-none"
        />
        <span className="text-sm text-muted">min por dia</span>
        {dirty && (
          <Button type="submit" disabled={save.isPending}>
            Salvar
          </Button>
        )}
      </form>
      <p className="text-xs text-muted">
        Entre {GOAL_MIN} e {GOAL_MAX} minutos. Conta o tempo em que um vídeo está tocando, ajustado pela velocidade.
      </p>
    </div>
  )
}

const LEADS = [0, 5, 10, 15] as const

function NotificationSettings({ enabled, lead }: { enabled: boolean; lead: (typeof LEADS)[number] }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const save = useMutation({
    mutationFn: (patch: { notificationsEnabled?: boolean; notifyLeadMinutes?: (typeof LEADS)[number] }) => window.api.settings.update(patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
    onError: (error) => toast(errorMessage(error), 'error')
  })
  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => save.mutate({ notificationsEnabled: e.target.checked })}
          className="size-4 accent-[var(--accent)]"
        />
        Ativar notificações do planner
      </label>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">Avisar</span>
        <div role="radiogroup" aria-label="Antecedência do aviso" className="inline-flex rounded-lg border border-border p-1">
          {LEADS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={lead === m}
              disabled={!enabled}
              onClick={() => save.mutate({ notifyLeadMinutes: m })}
              className={`rounded-md px-3 py-1 text-sm disabled:opacity-50 ${lead === m ? 'bg-accent-soft text-accent' : 'text-muted hover:text-text'}`}
            >
              {m === 0 ? 'na hora' : `${m} min antes`}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function SystemSettings({ openAtLogin, closeToTray, startInTray }: { openAtLogin: boolean; closeToTray: boolean; startInTray: boolean }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const save = useMutation({
    mutationFn: (patch: { openAtLogin?: boolean; closeToTray?: boolean; startInTray?: boolean }) => window.api.settings.update(patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
    onError: (error) => toast(errorMessage(error), 'error')
  })
  return (
    <div className="space-y-3">
      <Toggle checked={openAtLogin} onChange={(v) => save.mutate({ openAtLogin: v })}>
        Iniciar o Tramotak junto com o computador
      </Toggle>
      {openAtLogin && (
        <div className="pl-7">
          <Toggle checked={startInTray} onChange={(v) => save.mutate({ startInTray: v })}>
            Ao iniciar com o computador, ficar só na bandeja
          </Toggle>
        </div>
      )}
      <Toggle checked={closeToTray} onChange={(v) => save.mutate({ closeToTray: v })}>
        Ao fechar a janela, continuar aberto na bandeja do sistema
      </Toggle>
      <p className="text-xs text-muted">Para sair de vez, use “Sair” no ícone da bandeja. No Linux, alguns ambientes precisam de uma extensão para mostrar o ícone; abrir o Tramotak de novo também traz a janela de volta.</p>
    </div>
  )
}

export function SettingsPage() {
  const info = useQuery({ queryKey: ['app-info'], queryFn: () => window.api.app.info() })
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: () => window.api.settings.get(), staleTime: 0 })
  const toast = useToast()
  // `/settings#pomodoro`: abre já na seção pedida.
  const { hash } = useLocation()
  const loaded = settings.data !== undefined
  useEffect(() => {
    if (hash && loaded) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash, loaded])

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-8">
      <PageHeader title="Configurações" />

      <Section title="Aparência" description="Escolha um estilo pronto ou ajuste tema, cor, tamanho, cantos e fonte. A mudança vale na hora e fica salva neste computador.">
        <AppearanceSettings />
        <SubtitleSettings />
      </Section>

      <Section title="Meta diária" description="Quantos minutos você quer estudar por dia. Aparece na tela Início.">
        {settings.data ? <GoalSetting key={settings.data.dailyGoalMinutes} current={settings.data.dailyGoalMinutes} /> : null}
      </Section>

      <Section id="pomodoro" title="Pomodoro" description="Blocos de foco com pausas, para estudar com ritmo. O tempo de foco conta na meta diária.">
        {settings.data && <PomodoroSettings key={JSON.stringify(settings.data.pomodoro)} settings={settings.data.pomodoro} />}
      </Section>

      <Section title="Sistema" description="Como o Tramotak se comporta no seu computador.">
        {settings.data && <SystemSettings openAtLogin={settings.data.openAtLogin} closeToTray={settings.data.closeToTray} startInTray={settings.data.startInTray} />}
      </Section>

      <Section title="Notificações" description="Avisos do sistema para blocos de estudo com horário e um resumo do dia (a partir das 8h).">
        {settings.data && <NotificationSettings enabled={settings.data.notificationsEnabled} lead={settings.data.notifyLeadMinutes} />}
      </Section>

      <Section title="Janela flutuante" description="O vídeo da aula numa janela pequena que fica por cima das outras, para estudar enquanto usa outros programas.">
        {settings.data && <PipSettings key={JSON.stringify(settings.data.pip)} settings={settings.data.pip} />}
      </Section>

      <Section title="Vídeo e transcrição" description="Conversão de vídeos incompatíveis e transcrição automática das aulas.">
        {settings.data && <MediaSettings key={JSON.stringify(settings.data)} settings={settings.data} />}
      </Section>

      <Section id="ai" title="Inteligência artificial" description="Gere flashcards, questões, resumos e mapas mentais a partir das aulas. Dá para usar de graça (Gemini com a conta Google, OpenRouter ou um modelo local) ou com a sua própria chave.">
        {settings.data && <AiSettings key={settings.data.aiProvider} settings={settings.data} />}
        {settings.data && <ReviewSettings key={JSON.stringify(settings.data.review)} settings={settings.data.review} />}
      </Section>

      <Section id="backup" title="Dados e backup" description="Biblioteca, progresso e anotações ficam neste computador, na pasta abaixo.">
        {info.data && (
          <div className="flex items-center gap-3">
            <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-bg px-3 py-2 text-xs select-text" title={info.data.dataPath}>
              {info.data.dataPath}
            </code>
            <Button variant="ghost" onClick={() => window.api.app.openDataFolder().catch((e) => toast(errorMessage(e), 'error'))}>
              <FolderOpen size={16} /> Abrir pasta
            </Button>
          </div>
        )}
        {settings.data && (
          <div className="mt-5 border-t border-border pt-5">
            <BackupSettings settings={settings.data} />
          </div>
        )}
      </Section>

      <Section id="drive" title="Google Drive" description="Guarde o backup dos seus dados no Drive e assista a cursos que estão lá, sem baixar tudo. Usa a sua conta e o seu projeto do Google Cloud.">
        <DriveSettings />
      </Section>

      <Section title="Pacotes de estudo" description="Exporte baralhos, bancos de questões, cadernos, mapas e as anotações dos cursos para outro computador ou para outra pessoa, e importe pacotes recebidos.">
        <PackageSettings />
      </Section>

      <Section title="Atualizações">
        <UpdateSettings />
      </Section>

      <Section title="Sobre">
        {info.data ? (
          <>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm text-muted">
            <dt>Versão</dt>
            <dd className="text-text">{info.data.version}</dd>
            <dt>Sistema</dt>
            <dd className="text-text">{info.data.platform}</dd>
            <dt>Electron</dt>
            <dd className="text-text">{info.data.electron}</dd>
          </dl>
          <p className="mt-3 text-xs text-muted">
            O Tramotak é software livre e gratuito: você pode usá-lo, estudar o código, modificá-lo e redistribuí-lo nos termos da GNU GPL, versão 3 ou posterior.{' '}
            <button type="button" onClick={() => window.api.app.openLicense().catch((e) => toast(errorMessage(e), 'error'))} className="text-accent hover:underline">
              Ver licença
            </button>{' '}
            ·{' '}
            <a href="https://github.com/gabrielwaltrich/Tramotak" target="_blank" rel="noreferrer" className="text-accent underline">
              Código-fonte
            </a>
          </p>
          <p className="mt-1 text-xs text-muted">
            Inclui o FFmpeg (licença GPL), distribuído como programa separado para converter vídeos e extrair áudio.{' '}
            <button type="button" onClick={() => window.api.app.openFfmpegLicense().catch((e) => toast(errorMessage(e), 'error'))} className="text-accent hover:underline">
              Ver licença
            </button>
          </p>
          <p className="mt-1 text-xs text-muted">O leitor de PDF usa o pdf.js, da Mozilla (licença Apache 2.0).</p>
          <IntroSettings />
          </>
        ) : (
          <p className="text-sm text-muted">Carregando…</p>
        )}
      </Section>
    </div>
  )
}
