import { createWriteStream, mkdirSync, rmSync } from 'node:fs'
import { rename, rm, stat, utimes } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Database } from '../db/database'
import { remoteFileOfAsset, remoteFileOfLesson, type RemoteFile } from '../db/remote'
import { contentTypeFor } from '../protocol/range'
import type { DriveClient } from './client'
import { dropStaleVersions, getDriveCacheDir, pruneDriveCache, remoteCachePath } from './cache'

/** Acesso ao conteúdo dos arquivos que moram no Drive: cópia local sob demanda (pequenos) e streaming (vídeos). */
let client: DriveClient | null = null
export const setDriveClient = (c: DriveClient): void => void (client = c)
export const getDriveClient = (): DriveClient => requireClient()
const requireClient = (): DriveClient => {
  if (!client) throw new Error('Drive não iniciado')
  return client
}

const downloads = new Map<string, Promise<string>>()

/** Baixa o arquivo para o cache (uma vez; reaproveita se o tamanho bate) e devolve o caminho local. */
export function ensureLocal(file: RemoteFile): Promise<string> {
  const path = remoteCachePath(file.fileId, file.relPath, file.version)
  const running = downloads.get(path)
  if (running) return running
  const task = (async () => {
    const existing = await stat(path).catch(() => null)
    if (existing?.isFile() && existing.size === file.size) {
      const now = new Date()
      await utimes(path, now, now).catch(() => undefined) // marca o uso para a poda LRU
      return path
    }
    mkdirSync(dirname(path), { recursive: true })
    const response = await requireClient().media(file.fileId)
    const partial = `${path}.partial`
    try {
      await pipeline(Readable.fromWeb(response.body as never), createWriteStream(partial))
      await rename(partial, path)
    } catch (error) {
      rmSync(partial, { force: true })
      throw error
    }
    await dropStaleVersions(file.fileId, path).catch(() => undefined)
    await pruneDriveCache(new Set([path, ...downloads.keys()])).catch(() => undefined)
    return path
  })().finally(() => downloads.delete(path))
  downloads.set(path, task)
  return task
}

/** Caminho local do anexo, baixando do Drive se o curso for de lá. `null` = curso comum (usar o caminho de sempre). */
export async function localAssetPath(db: Database, assetId: number): Promise<string | null> {
  const file = remoteFileOfAsset(db, assetId)
  return file ? ensureLocal(file) : null
}

export async function localLessonPath(db: Database, lessonId: number): Promise<string | null> {
  const file = remoteFileOfLesson(db, lessonId)
  return file ? ensureLocal(file) : null
}

/** Trecho do vídeo direto do Drive, repassando o `Range` do player (pular no tempo funciona sem baixar tudo). */
export async function streamRemote(file: RemoteFile, rangeHeader: string | null): Promise<Response> {
  const upstream = await requireClient().media(file.fileId, rangeHeader)
  const headers: Record<string, string> = {
    'Content-Type': contentTypeFor(file.relPath),
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*'
  }
  for (const name of ['Content-Length', 'Content-Range']) {
    const value = upstream.headers.get(name)
    if (value) headers[name] = value
  }
  return new Response(upstream.body, { status: upstream.status, headers })
}

/** Apaga o cache esperando os downloads em andamento terminarem (para não sumir com um arquivo sendo gravado). */
export async function clearDriveCache(): Promise<void> {
  await Promise.allSettled([...downloads.values()])
  const dir = getDriveCacheDir()
  if (dir) await rm(dir, { recursive: true, force: true })
}
