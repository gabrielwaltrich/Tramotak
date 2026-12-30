import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { betaOffer, compareVersions, newestRelease, RELEASES_URL, type ReleaseEntry, type UpdateInfo, type UpdateMode, type UpdateState } from '@shared/updates'

const CHECK_EVERY_MS = 6 * 3600_000
const RELEASES_API = 'https://api.github.com/repos/gabrielwaltrich/Tramotak/releases'

/** Tipo de pacote no Linux, gravado pelo electron-builder em resources/package-type ("deb", "rpm"…). */
function linuxPackageType(): string | null {
  try {
    return readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim()
  } catch {
    return null
  }
}

/** Esta instalação consegue se atualizar sozinha? */
export function updateMode(): UpdateMode {
  // Dentro do Flatpak quem atualiza é o Flathub: sem busca nem aviso próprio (o Flatpak define FLATPAK_ID).
  if (process.env.FLATPAK_ID) return 'dev'
  if (!app.isPackaged && !process.env.TRAMOTAK_UPDATE_URL) return 'dev'
  if (process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE) return 'auto'
  if (process.platform === 'linux' && process.env.APPIMAGE) return 'auto'
  // .deb: instala com o pkexec (janela do sistema pedindo a senha).
  if (process.platform === 'linux' && linuxPackageType() === 'deb' && existsSync('/usr/bin/pkexec')) return 'auto'
  // O .exe portátil não tem como se trocar (e o macOS, sem suporte desde a 0.6.0, exigiria app assinado).
  return 'notify'
}

/** O .deb pede a senha do sistema para instalar (a interface avisa antes). */
export function needsPassword(): boolean {
  return process.platform === 'linux' && !process.env.APPIMAGE && linuxPackageType() === 'deb'
}

export interface UpdaterOptions {
  enabled: () => boolean
  /** A pessoa aceitou receber versões beta. */
  beta: () => boolean
  onState: (info: UpdateInfo) => void
  fetchImpl?: typeof fetch
}

/**
 * Atualizações pelas Releases do GitHub. No modo `auto` o electron-updater baixa em segundo plano e instala ao
 * reiniciar; no modo `notify` o app só consulta a última versão e oferece abrir a página dela.
 */
export class Updater {
  private state: UpdateState = { status: 'idle' }
  private readonly mode = updateMode()
  private timer: NodeJS.Timeout | null = null
  private beta: ReleaseEntry | null = null
  /** A pessoa pediu a beta oferecida: vale só para esta busca, sem marcar "receber betas". */
  private onlyOnce = false

  constructor(private readonly options: UpdaterOptions) {
    if (this.mode !== 'auto') return
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.logger = null
    // Para testar com um servidor local (ver docs): TRAMOTAK_UPDATE_URL=http://localhost:8090/
    if (process.env.TRAMOTAK_UPDATE_URL) {
      autoUpdater.forceDevUpdateConfig = !app.isPackaged
      autoUpdater.setFeedURL({ provider: 'generic', url: process.env.TRAMOTAK_UPDATE_URL })
    }
    autoUpdater.on('checking-for-update', () => this.set({ status: 'checking' }))
    autoUpdater.on('update-not-available', () => this.set({ status: 'none', checkedAt: Date.now() }))
    autoUpdater.on('update-available', (info) => this.set({ status: 'downloading', version: info.version, percent: 0 }))
    autoUpdater.on('download-progress', (p) => {
      const version = 'version' in this.state ? this.state.version : ''
      this.set({ status: 'downloading', version, percent: Math.round(p.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => this.set({ status: 'ready', version: info.version }))
    autoUpdater.on('error', (error) => this.set({ status: 'error', message: friendly(error) }))
  }

  info(): UpdateInfo {
    return { mode: this.mode, current: app.getVersion(), state: this.state, needsPassword: needsPassword(), beta: this.beta?.tag_name?.replace(/^v/, '') ?? null }
  }

  private set(state: UpdateState) {
    this.state = state
    this.options.onState(this.info())
  }

  /** Procura ao abrir (com um atraso, para não pesar no início) e a cada 6 h, se a pessoa deixou ligado. */
  start(delayMs = 15_000): void {
    if (this.mode === 'dev') return
    const tick = () => {
      if (this.options.enabled()) void this.check()
    }
    setTimeout(tick, delayMs).unref()
    this.timer = setInterval(tick, CHECK_EVERY_MS)
    this.timer.unref()
  }

  async check(): Promise<UpdateInfo> {
    if (this.mode === 'dev') return this.info()
    if (this.state.status === 'checking' || this.state.status === 'downloading' || this.state.status === 'ready') return this.info()
    if (this.mode === 'auto') {
      try {
        const beta = this.options.beta() || this.onlyOnce
        autoUpdater.allowPrerelease = beta
        // Beta só instala quando a pessoa manda (dá tempo de fazer backup); a estável também ao fechar o app.
        autoUpdater.autoInstallOnAppQuit = !beta
        await autoUpdater.checkForUpdates()
      } catch (error) {
        this.set({ status: 'error', message: friendly(error) })
      }
      await this.lookForBeta()
      return this.info()
    }
    this.set({ status: 'checking' })
    try {
      // /releases/latest só devolve versões estáveis; com beta, a escolha é feita na lista.
      const beta = this.options.beta()
      const json = await this.releases(beta ? '?per_page=15' : '/latest')
      const data: ReleaseEntry = (beta ? newestRelease(json as ReleaseEntry[]) : (json as ReleaseEntry)) ?? {}
      const latest = String(data.tag_name ?? '')
      if (latest && compareVersions(latest, app.getVersion()) > 0) {
        this.set({ status: 'available', version: latest.replace(/^v/, ''), url: data.html_url ?? RELEASES_URL })
      } else {
        this.set({ status: 'none', checkedAt: Date.now() })
      }
    } catch (error) {
      this.set({ status: 'error', message: friendly(error) })
    }
    await this.lookForBeta()
    return this.info()
  }

  private async releases(query: string): Promise<unknown> {
    const response = await (this.options.fetchImpl ?? fetch)(`${RELEASES_API}${query}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Tramotak' },
      signal: AbortSignal.timeout(20_000)
    })
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`)
    return response.json()
  }

  /** Sem "receber betas", só avisa que existe uma; sem conexão, fica quieto (a busca principal já diz). */
  private async lookForBeta(): Promise<void> {
    if (this.options.beta() || this.onlyOnce) this.beta = null
    else {
      try {
        this.beta = betaOffer((await this.releases('?per_page=15')) as ReleaseEntry[], app.getVersion())
      } catch {
        return
      }
    }
    this.options.onState(this.info())
  }

  /** Atualizar agora para a beta oferecida: baixa (modo `auto`) ou abre a página dela. */
  async installBeta(): Promise<void> {
    const offer = this.beta
    if (!offer || this.state.status === 'checking' || this.state.status === 'downloading') return
    if (this.mode !== 'auto') return shell.openExternal(offer.html_url ?? RELEASES_URL)
    this.onlyOnce = true
    this.state = { status: 'idle' }
    try {
      await this.check()
    } finally {
      this.onlyOnce = false
    }
  }

  /** Reinicia instalando a versão baixada (modo `auto`). */
  install(): void {
    // Reabre o app depois de instalar (no Windows o instalador faz isso; no Linux o electron-updater).
    if (this.state.status === 'ready') autoUpdater.quitAndInstall(false, true)
  }

  /** Abre a página da versão nova (modo `notify`). */
  openRelease(): Promise<void> {
    return shell.openExternal(this.state.status === 'available' ? this.state.url : RELEASES_URL)
  }
}

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|network|fetch failed|timeout/i.test(message)) return 'Sem conexão para procurar atualizações'
  return `Não foi possível procurar atualizações (${message.slice(0, 120)})`
}
