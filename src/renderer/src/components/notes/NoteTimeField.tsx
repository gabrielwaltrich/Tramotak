import { parseClock } from '@shared/ai'
import { formatClock } from '@shared/format'
import { TextInput } from '../Field'

/** O horário digitado em segundos; `undefined` se não mudou (mantém as frações), `null` se não der para entender. */
export function editedTime(text: string, original: number | null): number | null | undefined {
  if (original === null || text.trim() === formatClock(original)) return undefined
  return parseClock(text)
}

/** Campo para corrigir o horário de uma anotação de vídeo. */
export function NoteTimeField({ value, onChange, invalid }: { value: string; onChange: (value: string) => void; invalid: boolean }) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
      Horário no vídeo
      <TextInput value={value} onChange={(e) => onChange(e.target.value)} aria-label="Horário no vídeo" aria-invalid={invalid} className="w-28 tabular-nums" />
      {invalid && <span className="text-red-400">Use minutos:segundos, como 17:07.</span>}
    </label>
  )
}
