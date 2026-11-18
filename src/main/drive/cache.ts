import { extname, join } from 'node:path'

/** Cópias locais de arquivos do Drive (anexos, PDFs, legendas): baixadas na primeira vez que são usadas. */
let cacheDir = ''
export const setDriveCacheDir = (dir: string): void => void (cacheDir = dir)
export const getDriveCacheDir = (): string => cacheDir

/** Onde fica (ou ficaria) a cópia local; mantém a extensão para o resto do app reconhecer o tipo do arquivo. */
export function remoteCachePath(fileId: string, relPath: string): string {
  if (!cacheDir) throw new Error('Cache do Drive não iniciado')
  return join(cacheDir, `${fileId.replace(/[^\w-]/g, '_')}${extname(relPath).toLowerCase()}`)
}
