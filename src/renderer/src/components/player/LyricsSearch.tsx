import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'
import { formatClock } from '@shared/format'
import { guessSong, type LyricsResult } from '@shared/lyrics'
import { errorMessage } from '../../lib/api'
import { Button } from '../Button'
import { TextInput } from '../Field'

/** Procurar a letra na internet: mostra o que será enviado e só envia no clique. */
export function LyricsSearch({ lessonId, title, onUsed }: { lessonId: number; title: string; onUsed: (result: LyricsResult) => void }) {
  const [form, setForm] = useState(() => guessSong(title))
  const search = useMutation({ mutationFn: () => window.api.lessons.searchLyrics(form.track, form.artist) })
  const use = useMutation({
    mutationFn: (result: LyricsResult) => window.api.lessons.setOnlineLyrics(lessonId, result.text, result.synced),
    onSuccess: (_, result) => onUsed(result)
  })

  return (
    <div className="mb-3 space-y-2 rounded-lg border border-border p-3">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          search.mutate()
        }}
      >
        <TextInput value={form.track} onChange={(e) => setForm({ ...form, track: e.target.value })} aria-label="Música" placeholder="Música" className="min-w-40 flex-1" />
        <TextInput value={form.artist} onChange={(e) => setForm({ ...form, artist: e.target.value })} aria-label="Artista" placeholder="Artista (opcional)" className="min-w-40 flex-1" />
        <Button type="submit" disabled={!form.track.trim() || search.isPending}>
          {search.isPending ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar
        </Button>
      </form>
      <p className="text-xs text-muted">
        Só esses dois campos são enviados ao lrclib.net (serviço aberto e gratuito), e só quando você clica em Buscar. Confira os nomes antes.
      </p>
      {(search.isError || use.isError) && <p className="text-xs text-red-400">{errorMessage(search.error ?? use.error)}</p>}
      {search.data?.length === 0 && <p className="text-sm text-muted">Nada encontrado. Tente sem o artista ou com outra grafia.</p>}
      {search.data && search.data.length > 0 && (
        <ul className="max-h-56 space-y-1 overflow-y-auto" aria-label="Letras encontradas">
          {search.data.map((r) => (
            <li key={r.id} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-surface-2">
              <span className="min-w-0 flex-1 truncate text-sm">
                {r.track} · {r.artist}
                <span className="text-xs text-muted">
                  {r.durationSec ? ` · ${formatClock(r.durationSec)}` : ''} · {r.synced ? 'sincronizada' : 'sem horários'}
                </span>
              </span>
              <Button type="button" variant="ghost" onClick={() => use.mutate(r)} disabled={use.isPending}>
                Usar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
