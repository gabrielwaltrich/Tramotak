import { extname } from 'node:path'

export const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.avi', '.wmv', '.flv'])
/** Contêineres que o Chromium costuma não tocar ou toca só com certos codecs. */
export const RISKY_VIDEO_EXTS = new Set(['.mkv', '.mov', '.avi', '.wmv', '.flv'])
/** Áudio que o player toca: vira aula (mas, com o mesmo nome de um vídeo, continua anexo dele). */
export const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.opus', '.flac', '.aac'])
export const TEXT_EXTS = new Set(['.md', '.markdown', '.html', '.htm', '.txt'])
export const SUBTITLE_EXTS = new Set(['.srt', '.vtt'])
export const DOCUMENT_EXTS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.odt', '.odp', '.ods',
  '.csv', '.zip', '.rar', '.7z', '.epub', '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.py', '.js', '.ts', '.json', '.ipynb', '.sql'
])

const JUNK = new Set(['thumbs.db', 'desktop.ini', '.ds_store', 'icon\r'])

export type FileClass = 'video' | 'audio' | 'text' | 'subtitle' | 'document' | 'ignored'

export function isIgnored(name: string): boolean {
  return name.startsWith('.') || name.startsWith('~$') || JUNK.has(name.toLowerCase())
}

/** `.ts` é tanto TypeScript quanto vídeo MPEG-TS: o vídeo tem o byte 0x47 no início de cada pacote de 188. */
export function isMpegTs(head: Uint8Array): boolean {
  return head.length > 376 && head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47
}

export function classify(name: string): FileClass {
  if (isIgnored(name)) return 'ignored'
  const ext = extname(name).toLowerCase()
  if (VIDEO_EXTS.has(ext)) return 'video'
  if (AUDIO_EXTS.has(ext)) return 'audio'
  if (SUBTITLE_EXTS.has(ext)) return 'subtitle'
  if (TEXT_EXTS.has(ext)) return 'text'
  if (DOCUMENT_EXTS.has(ext)) return 'document'
  return 'ignored'
}
