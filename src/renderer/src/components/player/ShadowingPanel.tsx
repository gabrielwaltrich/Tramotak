import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, Loader2, Mic, Play, Square, Volume2 } from 'lucide-react'
import { checkDictation, slicePhrase, type ReadAlongLine, type WordRange } from '@shared/readAlong'
import { errorMessage } from '../../lib/api'
import { formatClock } from '@shared/format'
import { Button } from '../Button'
import { PhrasePicker } from './PhrasePicker'

export type TimedLine = ReadAlongLine & { start: number; end: number }
type Phase = 'idle' | 'listening' | 'ready' | 'recording' | 'done'
/** Teto de uma gravação esquecida ligada (e do tamanho enviado para conferir). */
const MAX_RECORDING_MS = 120_000

/** Shadowing: toca a frase, a pessoa grava a repetição no tempo dela, compara e confere. A gravação não é guardada. */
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
  /** Só um pedaço da frase, quando a pessoa escolhe. */
  const [part, setPart] = useState<WordRange | null>(null)
  const full = lines[at]
  const line = slicePhrase(full, part)
  /** Cancela o que a rodada atual deixou agendado (tempo, microfone). */
  const cancel = useRef<() => void>(() => {})
  /** Encerra a gravação em andamento, guardando o que foi falado. */
  const finish = useRef<() => void>(() => {})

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

  /** Toca a frase e deixa a gravação à espera do clique. */
  const run = async (position: number, range: WordRange | null = position === at ? part : null) => {
    stop()
    const video = videoRef.current
    const current = lines[position] && slicePhrase(lines[position], range)
    if (!video || !current) return setPhase('idle')
    let canceled = false
    let poll: ReturnType<typeof setInterval> | undefined
    cancel.current = () => {
      canceled = true
      clearInterval(poll)
    }
    setIndex(position)
    setPart(range)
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
    setPhase('ready')
  }

  const record = async () => {
    stop()
    let canceled = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    let stream: MediaStream | null = null
    const release = () => stream?.getTracks().forEach((t) => t.stop())
    cancel.current = () => {
      canceled = true
      clearTimeout(timeout)
      release()
    }
    const next = () => {
      setPhase('done')
      if (auto && at + 1 < lines.length) timeout = setTimeout(() => void run(at + 1), 800)
    }
    setRecording(null)
    setProblem(null)
    resetCheck()
    setPhase('recording')
    const chunks: Blob[] = []
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (canceled) return release()
      const recorder = new MediaRecorder(stream)
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onstop = () => {
        release()
        if (canceled) return
        const blob = new Blob(chunks, { type: recorder.mimeType })
        setRecording({ url: URL.createObjectURL(blob), blob })
        next()
      }
      recorder.start()
      finish.current = () => {
        clearTimeout(timeout)
        finish.current = () => {}
        recorder.stop()
      }
      timeout = setTimeout(() => finish.current(), MAX_RECORDING_MS)
    } catch {
      // Sem microfone, o shadowing continua: só não grava.
      if (canceled) return
      setProblem('Não consegui usar o microfone; repita em voz alta mesmo assim.')
      next()
    }
  }

  const busy = phase === 'listening' || phase === 'recording'
  return (
    <div className="space-y-3 py-2">
      <div className="flex items-center gap-3 text-xs text-muted">
        <label className="flex items-center gap-1.5">
          Frase
          <select
            value={at}
            onChange={(e) => void run(Number(e.target.value), null)}
            disabled={phase === 'recording'}
            aria-label="Escolher frase"
            className="max-w-64 rounded-md border border-border bg-surface px-2 py-1 text-text"
          >
            {lines.map((l, i) => (
              <option key={i} value={i}>
                {i + 1} · {formatClock(l.start)} · {l.text.slice(0, 40)}
              </option>
            ))}
          </select>
          de {lines.length}
        </label>
        <span role="status" className="font-medium text-accent">
          {phase === 'listening' ? 'Ouça…' : phase === 'ready' ? 'Sua vez: clique em Gravar' : phase === 'recording' ? 'Gravando… fale e depois pare' : ''}
        </span>
        <label className="ml-auto flex items-center gap-1.5">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Avançar sozinho
        </label>
      </div>
      <div className="rounded-lg bg-accent-soft px-3 py-2 text-lg leading-relaxed">{renderLine(line)}</div>
      {phase !== 'recording' && (
        <PhrasePicker
          key={at}
          text={full.text}
          range={part}
          onChange={(range) => {
            stop()
            setPart(range)
            setRecording(null)
            resetCheck()
            setPhase('idle')
          }}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {phase === 'recording' ? (
          <Button type="button" onClick={() => finish.current()}>
            <Square size={14} /> Parar gravação
          </Button>
        ) : phase === 'listening' ? (
          <Button
            type="button"
            onClick={() => {
              stop()
              setPhase('idle')
            }}
          >
            <Square size={14} /> Parar
          </Button>
        ) : phase === 'idle' ? (
          <Button type="button" onClick={() => void run(at)}>
            <Play size={14} /> Começar
          </Button>
        ) : (
          <>
            <Button type="button" onClick={() => void record()}>
              <Mic size={14} /> {recording ? 'Gravar de novo' : 'Gravar'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => void run(at)}>
              <Play size={14} /> Ouvir de novo
            </Button>
          </>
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
              {check.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Conferir fala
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
