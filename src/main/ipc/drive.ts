import { ipcMain, shell } from 'electron'
import { rm } from 'node:fs/promises'
import { IPC } from '@shared/ipc'
import type { DriveRoot } from '@shared/drive'
import { inspectBackup, stageRestore } from '../backup/backup'
import { DriveAuth } from '../drive/auth'
import { DriveBackup } from '../drive/backup'
import { DriveClient } from '../drive/client'
import { clearDriveCache, setDriveClient } from '../drive/files'
import type { Database } from '../db/database'
import { getInternal, setInternal } from '../db/settings'
import { SyncController } from '../sync/controller'
import { DriveSyncTransport } from '../sync/driveTransport'

export interface DriveRuntime {
  auth: DriveAuth
  client: DriveClient
  backup: DriveBackup
  sync: SyncController
}

const assertDriveId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[\w-]{5,200}$/.test(value)) throw new Error('Identificador do Drive inválido')
  return value
}

export function createDriveRuntime(db: Database, tmpDir: string): DriveRuntime {
  const auth = new DriveAuth(db, (url) => shell.openExternal(url))
  const client = new DriveClient(auth)
  setDriveClient(client)
  const backup = new DriveBackup({ db, client, tmpDir, connected: () => auth.status().connected })
  const transport = new DriveSyncTransport(client, {
    get: () => (typeof getInternal(db, 'sync.folderId') === 'string' ? (getInternal(db, 'sync.folderId') as string) : null),
    set: (id) => setInternal(db, 'sync.folderId', id)
  })
  const sync = new SyncController(db, () => transport, () => auth.status().connected)
  return { auth, client, backup, sync }
}

export function registerDriveIpc(runtime: DriveRuntime, opts: { userData: string; canRelaunch: boolean; restart: (relaunch: boolean) => void }): void {
  const { auth, client, backup, sync } = runtime

  ipcMain.handle(IPC.driveStatus, () => auth.status())
  ipcMain.handle(IPC.driveSetCredentials, (_e, clientId: string, clientSecret: string) => {
    auth.setCredentials(String(clientId ?? ''), String(clientSecret ?? ''))
    return auth.status()
  })
  ipcMain.handle(IPC.driveConnect, async () => {
    await auth.connect()
    auth.setAccount(await client.account())
    return auth.status()
  })
  ipcMain.handle(IPC.driveDisconnect, async () => {
    backup.setEnabled(false)
    sync.setEnabled(false)
    await auth.disconnect()
    return auth.status()
  })

  ipcMain.handle(IPC.driveFolders, (_e, parent: string | null, root: DriveRoot) =>
    client.folders(parent === null ? null : assertDriveId(parent), root === 'shared' ? 'shared' : 'mine')
  )

  // Backup na nuvem
  ipcMain.handle(IPC.driveBackupStatus, () => backup.status())
  ipcMain.handle(IPC.driveBackupSetEnabled, async (_e, enabled: boolean) => {
    backup.setEnabled(Boolean(enabled))
    return enabled ? backup.run() : backup.status()
  })
  ipcMain.handle(IPC.driveBackupNow, () => backup.run())
  ipcMain.handle(IPC.driveBackupList, () => backup.list())
  ipcMain.handle(IPC.driveBackupInspect, async (_e, id: string) => {
    const path = await backup.download(assertDriveId(id))
    try {
      return inspectBackup(path)
    } finally {
      await rm(path, { force: true })
    }
  })
  ipcMain.handle(IPC.driveBackupRestore, async (_e, id: string) => {
    const path = await backup.download(assertDriveId(id))
    try {
      inspectBackup(path) // recusa um arquivo que não seja backup válido antes de agendar a troca
      stageRestore(opts.userData, path)
    } finally {
      await rm(path, { force: true })
    }
    setTimeout(() => opts.restart(opts.canRelaunch), opts.canRelaunch ? 300 : 4000)
    return { relaunch: opts.canRelaunch }
  })

  ipcMain.handle(IPC.syncStatus, () => sync.status())
  ipcMain.handle(IPC.syncSetEnabled, async (_e, enabled: boolean) => {
    sync.setEnabled(Boolean(enabled))
    return enabled ? sync.run() : sync.status()
  })
  ipcMain.handle(IPC.syncSetNickname, (_e, nickname: string) => {
    sync.setNickname(String(nickname ?? ''))
    return sync.status()
  })
  ipcMain.handle(IPC.syncNow, () => sync.run())

  ipcMain.handle(IPC.driveClearCache, () => clearDriveCache())
}
