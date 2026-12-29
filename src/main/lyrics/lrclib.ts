import type { LyricsResult } from '@shared/lyrics'

const SEARCH_URL = 'https://lrclib.net/api/search'

/** Busca letras pelo nome da música e do artista: é tudo o que sai do computador, e só quando a pessoa pede. */
export async function searchLyrics(track: string, artist: string, fetchImpl: typeof fetch = fetch): Promise<LyricsResult[]> {
  const name = track.trim().slice(0, 200)
  if (!name) throw new Error('Escreva o nome da música')
  const url = new URL(SEARCH_URL)
  url.searchParams.set('track_name', name)
  if (artist.trim()) url.searchParams.set('artist_name', artist.trim().slice(0, 200))
  let response: Response
  try {
    response = await fetchImpl(url.toString(), { headers: { 'User-Agent': 'Tramotak' }, signal: AbortSignal.timeout(20_000) })
  } catch (error) {
    throw new Error('Não consegui conectar ao serviço de letras (lrclib.net). Confira a internet.', { cause: error })
  }
  if (!response.ok) throw new Error(`O serviço de letras respondeu ${response.status}. Tente de novo em instantes.`)
  const data: unknown = await response.json().catch(() => null)
  if (!Array.isArray(data)) throw new Error('Resposta inesperada do serviço de letras')
  return data
    .flatMap((raw: Record<string, unknown>) => {
      const synced = typeof raw.syncedLyrics === 'string' && raw.syncedLyrics.trim() !== ''
      const text = synced ? (raw.syncedLyrics as string) : typeof raw.plainLyrics === 'string' ? raw.plainLyrics : ''
      if (!text.trim()) return []
      const duration = Number(raw.duration)
      return [
        {
          id: Number(raw.id),
          track: String(raw.trackName ?? ''),
          artist: String(raw.artistName ?? ''),
          album: String(raw.albumName ?? ''),
          durationSec: Number.isFinite(duration) && duration > 0 ? duration : null,
          synced,
          text: text.slice(0, 100_000)
        }
      ]
    })
    .sort((a, b) => Number(b.synced) - Number(a.synced))
    .slice(0, 10)
}
