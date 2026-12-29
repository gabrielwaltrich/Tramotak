/** Letra encontrada no LRCLIB (serviço aberto e gratuito, mantido por colaboradores). */
export interface LyricsResult {
  id: number
  track: string
  artist: string
  album: string
  durationSec: number | null
  /** `true`: `text` é LRC, com o horário de cada verso. */
  synced: boolean
  text: string
}

/** Palpite de música e artista pelo nome do arquivo ("01 - Artista - Música (Official Video)"); a pessoa corrige. */
export function guessSong(title: string): { track: string; artist: string } {
  const clean = title
    .replace(/[([][^)\]]*(official|oficial|video|vídeo|audio|áudio|lyrics|letra|hd|4k|remaster)[^)\]]*[)\]]/gi, '')
    .replace(/_/g, ' ')
    .replace(/^\s*\d{1,3}\s*[-.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
  const parts = clean.split(/\s+[-–—]\s+/)
  return parts.length > 1 ? { artist: parts[0], track: parts.slice(1).join(' - ') } : { artist: '', track: clean }
}
