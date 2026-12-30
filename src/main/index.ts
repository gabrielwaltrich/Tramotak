import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, Notification, session, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { IPC, type AppInfo, type PomodoroCommand } from '@shared/ipc'
import { openDatabase, type Database } from './db/database'
import { getDashboard } from './db/dashboard'
import { getSettings, updateSettings } from './db/settings'
import { search } from './db/search'
import { registerCourseIpc } from './ipc/courses'
import { registerLessonIpc } from './ipc/lessons'
import { registerNoteIpc } from './ipc/notes'
import { registerFlashcardIpc } from './ipc/flashcards'
import { registerPlannerIpc } from './ipc/planner'
import { registerQuestionIpc } from './ipc/questions'
import { registerNotebookIpc } from './ipc/notebooks'
import { registerMediaIpc } from './ipc/media'
import { registerAiIpc } from './ipc/ai'
import { registerPdfIpc } from './ipc/pdf'
import { registerWordsIpc } from './ipc/words'
import { registerBackupIpc } from './ipc/backup'
import { createDriveRuntime, registerDriveIpc, type DriveRuntime } from './ipc/drive'
import { pruneDriveCache, setDriveCacheDir } from './drive/cache'
import { registerOnboardingIpc } from './ipc/onboarding'
import { registerDiagnosticsIpc } from './ipc/diagnostics'
import { ErrorLog, logFile } from './diagnostics'
import { applyPendingRestore, autoBackup } from './backup/backup'
import { startNewSyncIdentity } from './sync/identity'
import { FolderBackup, withTimeout } from './backup/folder'
import { getInternal, setInternal } from './db/settings'
import { startNotifier } from './notifier'
import { HIDDEN_FLAG } from './desktopEntry'
import { applyOpenAtLogin, applyTray } from './system'
import { Pomodoro } from './pomodoro'
import { DurationScanner } from './media/durations'
import { ensureMemoryStates } from './db/flashcards'
import { Updater } from './updater'
import { probe } from './media/ffmpeg'
import { handleMediaProtocol, registerMediaScheme } from './protocol/media'
import { PIP_CHILD_FLAG } from './pip/messages'
import { runPipChild } from './pip/child'
import { PipHost } from './pip/host'
import { processTransport, windowTransport } from './pip/transport'
import { choosePipMode } from './pip/mode'
import type { PipCommand, PipOpenRequest } from '@shared/pip'

registerMediaScheme()

let db: Database | undefined
let mainWindow: BrowserWindow | undefined
let pip: PipHost | undefined
let pomodoro: Pomodoro | undefined
let folderBackup: FolderBackup | undefined
let drive: DriveRuntime | undefined
/** O backup na pasta ao fechar já rodou (o segundo `before-quit` segue direto). */
let quitBackupDone = false
let installingUpdate = false
/** Aberto pelo início automático com "iniciar na bandeja": a janela é criada sem aparecer. */
let startHidden = false

const needsTray = (s: { closeToTray: boolean; openAtLogin: boolean; startInTray: boolean }) => s.closeToTray || (s.openAtLogin && s.startInTray)

/** O app está saindo (menu da bandeja, atualização, sistema): a janela pode fechar. */
let quitting = false

function showMainWindow(): void {
  if (!mainWindow) return createWindow()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0b0f',
    title: 'Tramotak',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  mainWindow = win
  // Com "fechar deixa na bandeja", o X só esconde a janela; sair de verdade é pelo menu da bandeja.
  win.on('close', (event) => {
    if (quitting || installingUpdate || !db || !getSettings(db).closeToTray) return
    event.preventDefault()
    win.hide()
  })
  // Fechar o app fecha também a janela flutuante.
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = undefined
    pip?.close()
    pomodoro?.stop()
  })

  win.once('ready-to-show', () => {
    if (startHidden) startHidden = false
    else win.show()
    // Gancho de teste: confirma que a janela abriu (usado para validar a reabertura depois de atualizar).
    if (process.env.TRAMOTAK_STARTED_FILE) writeFileSync(process.env.TRAMOTAK_STARTED_FILE, `${app.getVersion()} ${Date.now()}\n`, { flag: 'a' })
  })

  // Links externos abrem no navegador do sistema, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(db: Database): void {
  ipcMain.handle(
    IPC.appInfo,
    (): AppInfo => ({
      name: app.getName(),
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
      dataPath: app.getPath('userData')
    })
  )
  ipcMain.handle(IPC.filesOpenDataFolder, async () => {
    const error = await shell.openPath(app.getPath('userData'))
    if (error) throw new Error(error)
  })
  ipcMain.handle(IPC.openLicense, async () => {
    // Instalado, vem nos recursos (extraResources); em desenvolvimento, é o LICENSE do repositório.
    const error = await shell.openPath(app.isPackaged ? join(process.resourcesPath, 'LICENSE.txt') : join(app.getAppPath(), 'LICENSE'))
    if (error) throw new Error(error)
  })
  ipcMain.handle(IPC.dashboardGet, () => getDashboard(db))
  ipcMain.handle(IPC.searchQuery, (_e, text: unknown) => search(db, String(text ?? '').slice(0, 200)))
  ipcMain.handle(IPC.settingsGet, () => getSettings(db))
  ipcMain.handle(IPC.settingsUpdate, (_e, patch) => {
    const before = getSettings(db).pomodoro
    const settings = updateSettings(db, patch ?? {})
    pip?.settingsChanged(settings)
    if (patch?.openAtLogin !== undefined || patch?.startInTray !== undefined) applyOpenAtLogin(settings.openAtLogin, settings.startInTray)
    if (patch?.openAtLogin !== undefined || patch?.closeToTray !== undefined || patch?.startInTray !== undefined) applyTray(needsTray(settings), showMainWindow)
    pomodoro?.settingsChanged(before, settings.pomodoro)
    return settings
  })
}

/** Janela flutuante do player: janela do app ou processo separado em X11 (ver `choosePipMode`). */
function registerPip(db: Database, convertedDir: string): PipHost {
  const { mode, onTop } = choosePipMode(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform'))
  const host = new PipHost({
    db,
    convertedDir,
    createTransport: (options, handlers, fallback) =>
      mode === 'process' && !fallback ? processTransport(options, handlers) : windowTransport(options, handlers, onTop && !fallback),
    broadcast: (event) => mainWindow?.webContents.send(IPC.pipEvent, event),
    focusApp: () => {
      if (!mainWindow) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })
  ipcMain.handle(IPC.pipOpen, (_e, request: PipOpenRequest) => {
    if (!request || !Number.isInteger(request.lessonId)) throw new Error('Aula inválida')
    return host.open({
      lessonId: request.lessonId,
      time: Number.isFinite(request.time) ? request.time : 0,
      playing: request.playing === true,
      playback: request.playback,
      autoplayNext: request.autoplayNext !== false
    })
  })
  ipcMain.handle(IPC.pipClose, () => host.close())
  ipcMain.handle(IPC.pipCommand, (_e, command: PipCommand) => command && typeof command === 'object' && host.command(command))
  ipcMain.handle(IPC.pipStatus, () => host.status())
  return host
}

// O mesmo executável abre só a janela flutuante quando chamado pelo app com PIP_CHILD_FLAG.
const pipChild = process.argv.includes(PIP_CHILD_FLAG)
if (pipChild) runPipChild()

// Uma cópia do app por pasta de dados: duas abertas sobre o mesmo banco brigariam pelos dados. Abrir de novo só traz
// a janela existente para a frente. A janela flutuante é um processo do próprio app e não entra nessa conta.
const primary = pipChild || app.requestSingleInstanceLock()
if (!primary) app.quit()
else if (!pipChild) {
  app.on('second-instance', () => {
    if (mainWindow) showMainWindow()
  })
}

app.whenReady().then(() => {
  if (pipChild || !primary) return
  electronApp.setAppUserModelId('com.tramotak.app')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  const userData = app.getPath('userData')
  const dbPath = join(userData, 'tramotak.db')
  const errors = captureErrors(logFile(userData))
  const backupsDir = join(userData, 'backups')
  const restored = applyPendingRestore(userData, dbPath, backupsDir)
  if (restored) console.log('Backup restaurado')
  db = openDatabase(dbPath)
  // O backup traz o id e a pasta de sincronização do aparelho de origem: este banco passa a ser um dispositivo novo.
  if (restored) startNewSyncIdentity(db)
  // Cartas estudadas antes do FSRS (ou importadas) ganham a memória calculada pelo histórico.
  const migrated = ensureMemoryStates(db)
  if (migrated) console.log(`FSRS: memória calculada para ${migrated} cartas`)
  registerIpc(db)
  // Durações dos vídeos medidas pelo FFmpeg, em segundo plano (importação, revalidação e ao abrir o app).
  const durations = new DurationScanner({
    db,
    readDuration: async (file) => (await probe(file)).durationSec,
    onUpdate: (update) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.coursesDurationsUpdated, update)
    }
  })
  registerCourseIpc(db, (courseId) => void durations.request(courseId))
  ipcMain.handle(IPC.coursesFillDurations, (_e, id: unknown) => {
    if (Number.isInteger(id)) void durations.request(id as number)
  })
  registerLessonIpc(db)
  registerNoteIpc(db)
  registerFlashcardIpc(db)
  registerPlannerIpc(db)
  registerQuestionIpc(db)
  registerNotebookIpc(db)
  const convertedDir = join(app.getPath('userData'), 'converted')
  handleMediaProtocol(db, convertedDir)
  pip = registerPip(db, convertedDir)
  const mediaQueue = registerMediaIpc(db, convertedDir)
  registerAiIpc(db)
  registerPdfIpc(db)
  registerWordsIpc(db)
  folderBackup = new FolderBackup({ db, tmpDir: join(userData, 'backup-tmp') })
  setDriveCacheDir(join(userData, 'drive-cache'))
  void pruneDriveCache().catch(() => undefined)
  drive = createDriveRuntime(db, join(userData, 'backup-tmp'))
  const canRelaunch = !process.env.APPIMAGE && !process.env.PORTABLE_EXECUTABLE_FILE
  registerDriveIpc(drive, {
    userData,
    canRelaunch,
    restart: (relaunch) => {
      db?.close()
      db = undefined
      if (relaunch) app.relaunch()
      app.exit(0)
    }
  })
  registerBackupIpc({
    db,
    folder: folderBackup,
    tmpDir: join(userData, 'backup-tmp'),
    userData,
    backupsDir,
    appVersion: app.getVersion(),
    // AppImage e .exe portátil rodam de uma cópia temporária que some ao sair, e relançar dali não é confiável:
    // nesses casos o app fecha e a restauração acontece quando a pessoa abrir de novo.
    canRelaunch: !process.env.APPIMAGE && !process.env.PORTABLE_EXECUTABLE_FILE,
    restart: (relaunch) => {
      db?.close()
      db = undefined
      if (relaunch) app.relaunch()
      app.exit(0)
    }
  })
  registerDiagnosticsIpc({ db, log: errors, dbPath, userData, app: { version: app.getVersion(), isPackaged: app.isPackaged, execPath: process.execPath, locale: app.getLocale() } })
  registerOnboardingIpc({
    db,
    userData,
    // Instalado, o exemplo vem nos recursos (extraResources); em desenvolvimento e no E2E, de resources/ no repositório.
    sampleSource: app.isPackaged ? join(process.resourcesPath, 'sample-course') : join(app.getAppPath(), 'resources', 'sample-course'),
    onImported: (courseId) => void durations.request(courseId)
  })
  scheduleAutoBackup(backupsDir)
  const { openAtLogin, startInTray } = getSettings(db)
  startHidden = process.argv.includes(HIDDEN_FLAG) && openAtLogin && startInTray
  createWindow()
  const system = getSettings(db)
  // Refeito a cada abertura: o AppImage pode ter mudado de lugar.
  if (system.openAtLogin) applyOpenAtLogin(true, system.startInTray)
  applyTray(needsTray(system), showMainWindow)
  setTimeout(() => void durations.requestAll(), 3000)

  const updater = new Updater({
    enabled: () => (db ? getSettings(db).autoUpdateCheck : false),
    beta: () => (db ? getSettings(db).betaUpdates : false),
    onState: (info) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.updatesState, info)
    }
  })
  ipcMain.handle(IPC.updatesInfo, () => updater.info())
  ipcMain.handle(IPC.updatesCheck, () => updater.check())
  ipcMain.handle(IPC.updatesInstall, () => {
    // O instalador espera o app fechar: nada de backup demorado na saída.
    installingUpdate = true
    return updater.install()
  })
  ipcMain.handle(IPC.updatesOpenRelease, () => updater.openRelease())
  ipcMain.handle(IPC.updatesInstallBeta, () => updater.installBeta())
  updater.start()

  // Ao sair, encerra o trabalho em segundo plano (FFmpeg, whisper) para nenhum processo filho segurar o app.
  app.on('before-quit', (event) => {
    quitting = true
    // Backup na pasta escolhida ao fechar, se algo mudou: a saída espera até 20 s e depois fecha de qualquer jeito.
    const pendingFolder = Boolean(folderBackup?.status().path && folderBackup.changed())
    const pendingDrive = Boolean(drive?.backup.status().enabled && drive.auth.status().connected && drive.backup.changed())
    const pendingSync = Boolean(drive?.sync.hasPending())
    if (!quitBackupDone && !installingUpdate && db && (pendingFolder || pendingDrive || pendingSync)) {
      quitBackupDone = true
      event.preventDefault()
      void withTimeout(Promise.all([pendingFolder ? folderBackup!.run() : null, pendingDrive ? drive!.backup.run() : null, pendingSync ? drive!.sync.run() : null]), 20_000, 'tempo esgotado')
        .catch((error) => console.error('Backup na pasta ao fechar falhou:', error))
        .finally(() => app.quit())
      return
    }
    durations.stop()
    mediaQueue.cancelAll()
    pip?.close()
    // Preferências guardadas pela janela (aparência etc.) vão para o disco já, mesmo que o fechamento demore e o
    // processo acabe encerrado à força (ex.: instalador de atualização).
    session.defaultSession.flushStorageData()
  })
  startNotifier(db, () => mainWindow)
  pomodoro = registerPomodoro(db)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

/**
 * Registro de erros do "Relatar problema": exceções e promessas sem tratamento, processos que caíram, `console.error`
 * e falhas dos pedidos da interface (o canal IPC vai junto). Chamado antes de registrar qualquer handler.
 */
function captureErrors(file: string): ErrorLog {
  const log = new ErrorLog(file)
  // "Monitor" só observa: o comportamento padrão do Electron diante da exceção continua o mesmo.
  process.on('uncaughtExceptionMonitor', (error) => log.error('principal', error))
  process.on('unhandledRejection', (reason) => log.error('principal', reason))
  app.on('render-process-gone', (_e, _wc, d) => log.add('error', 'processo', `A interface parou: ${d.reason} (código ${d.exitCode})`))
  app.on('child-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit') log.add('error', 'processo', `Processo ${d.type}${d.name ? ` (${d.name})` : ''} parou: ${d.reason} (código ${d.exitCode})`)
  })
  const consoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    consoleError(...args)
    // O Electron já escreve aqui cada pedido que falhou; esse vai para o registro pelo `ipcMain.handle` abaixo.
    if (typeof args[0] === 'string' && args[0].startsWith('Error occurred in handler for')) return
    const [first, ...rest] = args
    const error = args.find((a): a is Error => a instanceof Error)
    log.add('error', 'principal', [first, ...rest.filter((a) => !(a instanceof Error))].map((a) => (a instanceof Error ? a.message : String(a))).join(' ') || 'erro', error?.stack?.split('\n').slice(1, 9).join('\n'))
  }
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) =>
    handle(channel, async (event, ...args) => {
      try {
        return await listener(event, ...args)
      } catch (error) {
        // A interface mostra o erro; aqui fica o registro com o pedido que falhou.
        log.add('warn', 'ipc', `${channel}: ${error instanceof Error ? error.message : String(error)}`)
        throw error
      }
    })
  return log
}

/** Pomodoro no processo principal: comandos da interface, estado para todas as janelas e aviso do sistema. */
function registerPomodoro(db: Database): Pomodoro {
  const timer = new Pomodoro({
    db,
    notify: (title, body) => {
      if (!Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => {
        if (!mainWindow) return
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.show()
        mainWindow.focus()
      })
      n.show()
    },
    broadcast: (view) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.pomodoroState, view)
    }
  })
  ipcMain.handle(IPC.pomodoroGet, () => timer.view())
  ipcMain.handle(IPC.pomodoroCommand, (_e, cmd: unknown) => timer.command(cmd as PomodoroCommand))
  return timer
}

/**
 * Backup automático: um minuto depois de abrir e a cada hora (só grava se o último tiver mais de ~20 h). Na pasta
 * escolhida, uma tentativa que falhou é repetida na hora seguinte.
 */
function scheduleAutoBackup(backupsDir: string): void {
  const run = () => {
    if (!db) return
    // A pasta escolhida vale por si: escolher uma já é pedir os backups nela.
    if (folderBackup?.due()) void folderBackup.run()
    if (drive?.backup.due()) void drive.backup.run()
    if (!getSettings(db).autoBackup) return
    try {
      const last = getInternal(db, 'lastAutoBackupAt')
      if (autoBackup(db, backupsDir, typeof last === 'number' ? last : null)) setInternal(db, 'lastAutoBackupAt', Math.floor(Date.now() / 1000))
    } catch (error) {
      console.error('Backup automático falhou:', error)
    }
  }
  setTimeout(run, 60_000).unref()
  setInterval(run, 3600_000).unref()
  // Sincronização com outros dispositivos: ao abrir e a cada 5 minutos (só faz algo se estiver ligada).
  setTimeout(() => void drive?.sync.run(), 20_000).unref()
  setInterval(() => void drive?.sync.run(), 300_000).unref()
}

app.on('will-quit', () => {
  db?.close()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
