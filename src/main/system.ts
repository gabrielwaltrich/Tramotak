import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, Menu, nativeImage, Tray } from 'electron'
import { desktopEntry, HIDDEN_FLAG } from './desktopEntry'

/** Liga ou desliga o "iniciar com o computador". Em desenvolvimento não faz nada (registraria o Electron solto). */
export function applyOpenAtLogin(enabled: boolean, hidden: boolean): void {
  if (!app.isPackaged) return
  // AppImage e .exe portátil rodam de uma cópia temporária: o que se registra é o arquivo que a pessoa abriu.
  const exec = process.env.APPIMAGE ?? process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: enabled, path: exec, args: hidden ? [HIDDEN_FLAG] : [] })
    return
  }
  const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'tramotak.desktop')
  if (!enabled) return rmSync(file, { force: true })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, desktopEntry(exec, hidden))
}

let tray: Tray | null = null

/** Ícone na bandeja enquanto alguma opção que depende dele estiver ligada. */
export function applyTray(enabled: boolean, show: () => void): void {
  if (!enabled) {
    tray?.destroy()
    tray = null
    return
  }
  if (tray) return
  const file = app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources', 'icon.png')
  const size = process.platform === 'win32' ? 16 : 22
  tray = new Tray(nativeImage.createFromPath(file).resize({ width: size, height: size }))
  tray.setToolTip('Tramotak')
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir o Tramotak', click: show }, { type: 'separator' }, { label: 'Sair', click: () => app.quit() }]))
  tray.on('click', show)
}
