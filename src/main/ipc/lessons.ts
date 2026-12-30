import { readFile, stat } from 'node:fs/promises'
import { repairTsLesson } from '../scanner/repairTs'
import { extname } from 'node:path'
import { ipcMain, shell } from 'electron'
import type { ProgressUpdate } from '@shared/course'
import { IPC } from '@shared/ipc'
import type { Database } from '../db/database'
import {
  assetFilePath,
  getLessonView,
  lessonFilePath,
  saveProgress,
  setCompleted,
  setDuration,
  setFavorite
} from '../db/lessons'
import { localAssetPath, localLessonPath } from '../drive/files'
import { getAudioPdf, setAudioPdf } from '../db/audioPdf'
import { searchLyrics } from '../lyrics/lrclib'
import { getReadAlong, setOnlineLyrics, setPastedText, setPastedTranslation, setReadAlongText } from '../db/readAlong'

/** Aulas de texto maiores que isso não são carregadas inline. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024

function assertId(id: unknown): number {
  if (!Number.isInteger(id)) throw new Error('Identificador inválido')
  return id as number
}

const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : null)

async function openPath(path: string) {
  const error = await shell.openPath(path)
  if (error) throw new Error(`Não foi possível abrir o arquivo: ${error}`)
}

export function registerLessonIpc(db: Database): void {
  ipcMain.handle(IPC.lessonsGet, async (_e, id: number) => {
    await repairTsLesson(db, assertId(id))
    return getLessonView(db, id)
  })

  ipcMain.handle(IPC.lessonsText, async (_e, id: number) => {
    const lessonId = assertId(id)
    const path = (await localLessonPath(db, lessonId)) ?? lessonFilePath(db, lessonId)
    const info = await stat(path).catch(() => null)
    if (!info) throw new Error('Arquivo não encontrado no disco')
    if (info.size > MAX_TEXT_BYTES) throw new Error('Arquivo de texto grande demais para exibir aqui')
    const ext = extname(path).toLowerCase()
    const format = ext === '.md' || ext === '.markdown' ? 'markdown' : ext === '.html' || ext === '.htm' ? 'html' : 'text'
    return { format, content: await readFile(path, 'utf8') }
  })

  ipcMain.handle(IPC.progressSave, (_e, update: ProgressUpdate) =>
    saveProgress(db, {
      lessonId: assertId(update?.lessonId),
      positionSec: update.positionSec === null ? null : (finite(update.positionSec) ?? 0),
      durationSec: finite(update.durationSec),
      watchedSec: Math.min(finite(update.watchedSec) ?? 0, 600)
    })
  )

  ipcMain.handle(IPC.progressSetCompleted, (_e, id: number, value: boolean) => setCompleted(db, assertId(id), Boolean(value)))
  ipcMain.handle(IPC.lessonsSetFavorite, (_e, id: number, value: boolean) => setFavorite(db, assertId(id), Boolean(value)))
  ipcMain.handle(IPC.lessonsSetDuration, (_e, id: number, sec: number) => setDuration(db, assertId(id), finite(sec) ?? 0))

  ipcMain.handle(IPC.lessonsAudioPdf, (_e, id: number) => getAudioPdf(db, assertId(id)))
  ipcMain.handle(IPC.lessonsSetAudioPdf, (_e, id: number, relPath: unknown) => setAudioPdf(db, assertId(id), relPath))

  ipcMain.handle(IPC.lessonsReadAlong, (_e, id: number) => getReadAlong(db, assertId(id)))
  ipcMain.handle(IPC.lessonsSetPastedTranslation, (_e, id: unknown, text: unknown) => setPastedTranslation(db, assertId(id), text))
  ipcMain.handle(IPC.lessonsSetPastedText, (_e, id: unknown, text: unknown) => setPastedText(db, assertId(id), text))
  ipcMain.handle(IPC.lyricsSearch, (_e, track: unknown, artist: unknown) => searchLyrics(String(track ?? ''), String(artist ?? '')))
  ipcMain.handle(IPC.lessonsSetOnlineLyrics, (_e, id: unknown, text: unknown, synced: unknown) => setOnlineLyrics(db, assertId(id), text, synced))
  ipcMain.handle(IPC.lessonsSetReadAlongText, (_e, id: number, relPath: unknown) => setReadAlongText(db, assertId(id), relPath))

  ipcMain.handle(IPC.filesOpenLesson, async (_e, id: number) => openPath((await localLessonPath(db, assertId(id))) ?? lessonFilePath(db, assertId(id))))
  ipcMain.handle(IPC.filesOpenAsset, async (_e, id: number) => openPath((await localAssetPath(db, assertId(id))) ?? assetFilePath(db, assertId(id))))
  ipcMain.handle(IPC.filesShowLesson, async (_e, id: number) => {
    const local = await localLessonPath(db, assertId(id))
    if (local) return shell.showItemInFolder(local)
    shell.showItemInFolder(lessonFilePath(db, assertId(id)))
  })
}
