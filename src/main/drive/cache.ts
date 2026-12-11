import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'

/** Cópias locais de arquivos do Drive (anexos, PDFs, legendas): baixadas na primeira vez que são usadas. */
let cacheDir = ''
export const setDriveCacheDir = (dir: string): void => void (cacheDir = dir)
export const getDriveCacheDir = (): string => cacheDir

/** Limite do cache (bytes); acima dele as cópias menos usadas são apagadas. */
export const DEFAULT_CACHE_LIMIT = 2 * 1024 ** 3
let cacheLimit = DEFAULT_CACHE_LIMIT
export const setDriveCacheLimit = (bytes: number): void => void (cacheLimit = bytes)

const safeId = (fileId: string) => fileId.replace(/[^\w-]/g, '_')

/**
 * Onde fica (ou ficaria) a cópia local; mantém a extensão para o resto do app reconhecer o tipo do arquivo.
 * A versão (md5/data do Drive) entra no nome: arquivo editado no Drive vira outra cópia, mesmo com o mesmo tamanho.
 */
export function remoteCachePath(fileId: string, relPath: string, version = ''): string {
  if (!cacheDir) throw new Error('Cache do Drive não iniciado')
  const tag = version ? `-${createHash('sha1').update(version).digest('hex').slice(0, 8)}` : ''
  return join(cacheDir, `${safeId(fileId)}${tag}${extname(relPath).toLowerCase()}`)
}

/** Apaga as cópias de outras versões do mesmo arquivo (e as de antes do versionamento). */
export async function dropStaleVersions(fileId: string, keepPath: string): Promise<void> {
  if (!cacheDir || !existsSync(cacheDir)) return
  const id = safeId(fileId)
  for (const name of await readdir(cacheDir).catch(() => [] as string[])) {
    const path = join(cacheDir, name)
    const isSame = name === `${id}${extname(name)}` || (name.startsWith(`${id}-`) && /^-[0-9a-f]{8}$/.test(name.slice(id.length, id.length + 9)))
    if (isSame && path !== keepPath && !name.endsWith('.partial')) await rm(path, { force: true })
  }
}

/** Poda LRU (pela data de último uso): remove as mais antigas até caber no limite, poupando as `keep`. */
export async function pruneDriveCache(keep: ReadonlySet<string> = new Set(), limit = cacheLimit): Promise<number> {
  if (!cacheDir) return 0
  const names = await readdir(cacheDir).catch(() => [] as string[])
  const files: { path: string; size: number; used: number }[] = []
  for (const name of names) {
    if (name.endsWith('.partial')) continue
    const path = join(cacheDir, name)
    const info = await stat(path).catch(() => null)
    if (info?.isFile()) files.push({ path, size: info.size, used: Math.max(info.atimeMs, info.mtimeMs) })
  }
  let total = files.reduce((sum, f) => sum + f.size, 0)
  let removed = 0
  for (const f of files.sort((a, b) => a.used - b.used)) {
    if (total <= limit) break
    if (keep.has(f.path)) continue
    await rm(f.path, { force: true })
    total -= f.size
    removed++
  }
  return removed
}
