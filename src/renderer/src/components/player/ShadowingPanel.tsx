import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, Mic, Play, Square, Volume2 } from 'lucide-react'
import { checkDictation, shadowSeconds, type ReadAlongLine } from '@shared/readAlong'
import { errorMessage } from '../../lib/api'
import { Button } from '../Button'

export type TimedLine = ReadAlongLine & { start: number; end: number }
type Phase = 'idle' | 'listening' | 'repeating' | 'done'

/** Shadowing: toca a frase, grava a repetição, deixa comparar e conferir. A gravação não é guardada. */
export function ShadowingPanel({ lines, first, language, videoRef, renderLine }: {
  lines: TimedLine[]
  first: number
  language: string
  videoRef: RefObject<HTMLVideoElement | null>
  renderLine: (line: TimedLine) => ReactNode
}) {
  const [index, setIndex] = useState(first)
  const [phase, setPhase] = useState<Phase>('idle')
  const [auto, setAuto] = useState(false)
  const [recording, setRecording] = useState<{ url: string; blob: Blob } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const at = Math.min(index, lines.length - 1)
  const line = lines[at]
  /** Cancela o que a rodada atual deixou agendado (tempo, microfone). */
  const cancel = useRef<() => void>(() => {})

  const check = useMutation({
    mutationFn: async (blob: Blob) => checkDictation(line.text, await window.api.media.checkSpeech(new Uint8Array(await blob.arrayBuffer()), language))
  })
  const resetCheck = check.reset

  const stop = useCallback(() => {
    cancel.current()
    cancel.current = () => {}
    videoRef.current?.pause()
  }, [videoRef])
  useEffect(() => stop, [stop])
  useEffect(() => () => {
    if (recording) URL.revokeObjectURL(recording.url)
  }, [recording])

  const run = async (position: number) => {
    stop()
    const video = videoRef.current
    const current = lines[position]
    if (!video || !current) return setPhase('idle')
    let canceled = false
    let poll: ReturnType<typeof setInterval> | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let stream: MediaStream | null = null
    const release = () => stream?.getTracks().forEach((t) => t.stop())
    cancel.current = () => {
      canceled = true
      clearInterval(poll)
      clearTimeout(timeout)
      release()
    }
    setIndex(position)
    setRecording(null)
    setProblem(null)
    resetCheck()
    setPhase('listening')
    video.currentTime = current.start
    await video.play().catch(() => {})
    await new Promise<void>((resolve) => {
      // Para antes do fim do arquivo: se ele "termina", o player passa para a próxima aula.
      const until = Math.min(current.end, (video.duration || Infinity) - 0.25) - 0.05
      poll = setInterval(() => {
        if (video.currentTime >= until || video.ended) resolve()
      }, 50)
    })
    clearInterval(poll)
    if (canceled) return
    video.pause()
    setPhase('repeating')

    let recorder: MediaRecorder | null = null
    const chunks: Blob[] = []
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (canceled) return release()
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.start()
    } catch {
      // Sem microfone, o shadowing continua: só não grava.
      setProblem('Não consegui usar o microfone; repita em voz alta mesmo assim.')
    }
    timeout = setTimeout(() => {
      const next = () => {
        setPhase('done')
        if (auto && position + 1 < lines.length) timeout = setTimeout(() => void run(position + 1), 800)
      }
      if (!recorder) return next()
      recorder.onstop = () => {
        release()
        if (canceled) return
        const blob = new Blob(chunks, { type: recorder.mimeType })
        setRecording({ url: URL.createObjectURL(blob), blob })
        next()
      }
      recorder.stop()
    }, shadowSeconds(current, video.playbackRate) * 1000)
  }

  const busy = phase === 'listening' || phase === 'repeating'
  return (
    <div className="space-y-3 py-2">
      <div className="flex items-center gap-3 text-xs text-muted">
        <span>
          Frase {at + 1} de {lines.length}
        </span>
        <span role="status" className="font-medium text-accent">
          {phase === 'listening' ? 'Ouça…' : phase === 'repeating' ? 'Sua vez: repita' : ''}
        </span>
        <label className="ml-auto flex items-center gap-1.5">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Avançar sozinho
        </label>
      </div>
      <div className="rounded-lg bg-accent-soft px-3 py-2 text-lg leading-relaxed">{renderLine(line)}</div>
      <div className="flex flex-wrap gap-2">
        {busy ? (
          <Button
            type="button"
            onClick={() => {
              stop()
              setPhase('idle')
            }}
          >
            <Square size={14} /> Parar
          </Button>
        ) : (
          <Button type="button" onClick={() => void run(at)}>
            <Play size={14} /> {phase === 'done' ? 'Repetir' : 'Começar'}
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={at <= 0} onClick={() => void run(at - 1)}>
          Anterior
        </Button>
        <Button type="button" variant="ghost" disabled={at >= lines.length - 1} onClick={() => void run(at + 1)}>
          Próxima
        </Button>
        {recording && !busy && (
          <>
            <Button type="button" variant="ghost" onClick={() => void new Audio(recording.url).play().catch(() => {})}>
              <Volume2 size={14} /> Minha voz
            </Button>
            <Button type="button" variant="ghost" disabled={check.isPending} onClick={() => check.mutate(recording.blob)}>
              {check.isPending ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />} Conferir fala
            </Button>
          </>
        )}
      </div>
      {problem && <p className="text-xs text-muted">{problem}</p>}
      {check.isError && <p className="text-xs text-red-400">{errorMessage(check.error)}</p>}
      {check.data && (
        <p className="text-sm select-text">
          <span className="mr-2 font-medium">{check.data.percent}% entendido</span>
          {check.data.words.map((w, i) => (
            <span key={i} className={w.ok ? '' : 'text-red-400 underline'}>
              {w.text}{' '}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
