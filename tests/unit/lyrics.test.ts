import { describe, expect, it } from 'vitest'
import { guessSong } from '@shared/lyrics'
import { searchLyrics } from '../../src/main/lyrics/lrclib'

describe('busca de letra', () => {
  it('tira música e artista do nome do arquivo', () => {
    expect(guessSong('01 - John Lennon - Imagine (Official Video)')).toEqual({ artist: 'John Lennon', track: 'Imagine' })
    expect(guessSong('All_My_Life')).toEqual({ artist: '', track: 'All My Life' })
  })

  it('envia só música e artista e põe as sincronizadas primeiro', async () => {
    let asked = ''
    const impl = (async (url: string) => {
      asked = url
      return new Response(
        JSON.stringify([
          { id: 1, trackName: 'Imagine', artistName: 'John Lennon', duration: 187, plainLyrics: 'Imagine', syncedLyrics: null },
          { id: 2, trackName: 'Imagine', artistName: 'John Lennon', duration: 187, syncedLyrics: "[00:14.43] Imagine there's no heaven" },
          { id: 3, trackName: 'Instrumental', artistName: 'x', syncedLyrics: null, plainLyrics: null }
        ])
      )
    }) as unknown as typeof fetch
    const found = await searchLyrics(' Imagine ', 'John Lennon', impl)
    expect([...new URL(asked).searchParams.keys()]).toEqual(['track_name', 'artist_name'])
    expect(found.map((r) => [r.id, r.synced])).toEqual([[2, true], [1, false]])
    await expect(searchLyrics('  ', '', impl)).rejects.toThrow()
  })
})
