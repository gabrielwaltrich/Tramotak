import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ear, EyeOff, Languages, Loader2, Mic, MicVocal, PencilLine, Pickaxe, Play, RefreshCw, Repeat, Search } from 'lucide-react'
import { formatClock } from '@shared/format'
import { bareWord, checkDictation, currentLine, slicePhrase, type ReadAlongLine, type WordRange } from '@shared/readAlong'
import { wordKey } from '@shared/words'
import { SPOKEN_LANGUAGES } from '@shared/languages'
import { errorMessage } from '../../lib/api'
import { lyricsSearchUrl } from '../../lib/lyricsSearch'
import { useMediaJobs } from '../../lib/useMediaJobs'
import { Button } from '../Button'
import { TextArea, TextInput } from '../Field'
import { useToast } from '../Toast'
import { MineWordForm, type MinedWord } from './MineWordForm'
import { ShadowingPanel, type TimedLine } from './ShadowingPanel'
import { PhrasePicker } from './PhrasePicker'
import { LyricsSearch } from './LyricsSearch'
import { useTranslation } from './useTranslation'
import { RedoTranslation } from './RedoTranslation'
import { AI_PROVIDERS } from '@shared/ai'

interface Range {
  from: number
  to: number
}

const toggle = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${on ? 'border-accent bg-accent-soft' : 'border-border hover:bg-surface-2'}`

/** Ler junto com o áudio: frases destacadas, repetição de frase ou trecho, texto escondido e ditado. */
export function ReadAlongPanel({ lessonId, title, videoRef }: { lessonId: number; title: string; videoRef: RefObject<HTMLVideoElement | null> }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const queryKey = ['read-along', lessonId]
  const { data, translations, translate, progress, running, percent } = useTranslation(lessonId)
  const job = useMediaJobs().find((j) => j.kind === 'transcribe' && j.lessonId === lessonId && (j.status === 'running' || j.status === 'queued'))
  // Idioma do que se ouve nesta aba (transcrição e conferência da fala); o das Configurações vale para o resto.
  const [language, setLanguage] = useState(() => localStorage.getItem('readAlong.language') ?? 'en')
  const [shadowing, setShadowing] = useState(false)
  const [searching, setSearching] = useState(false)
  /** Modo letra: a frase atual grande e no centro, como nos aplicativos de música. */
  const [big, setBig] = useState(() => localStorage.getItem('readAlong.big') === '1')
  const languagePicker = (
    <label className="inline-flex items-center gap-2 text-xs text-muted">
      Idioma do áudio
      <select
        value={language}
        onChange={(e) => {
          localStorage.setItem('readAlong.language', e.target.value)
          setLanguage(e.target.value)
        }}
        className="rounded-md border border-border bg-surface px-2 py-1.5 text-text"
      >
        {SPOKEN_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  )
  const choose = useMutation({
    mutationFn: (relPath: string | null) => window.api.lessons.setReadAlongText(lessonId, relPath),
    onSuccess: () => {
      setRange(null)
      setPractice(0)
      return queryClient.invalidateQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey: ['read-along-translations', lessonId] }))
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const [pasting, setPasting] = useState<string | null>(null)
  const paste = useMutation({
    mutationFn: (text: string) => window.api.lessons.setPastedText(lessonId, text),
    onSuccess: () => {
      setPasting(null)
      setRange(null)
      setPractice(0)
      return queryClient.invalidateQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey: ['read-along-translations', lessonId] }))
    },
    onError: (error) => toast(errorMessage(error), 'error')
  })
  const transcribe = useMutation({
    mutationFn: () => window.api.media.enqueue('transcribe', lessonId, language),
    onError: (error) => toast(errorMessage(error), 'error')
  })

  // Palavras que a pessoa marcou como novas (e ainda não aprendeu) aparecem sublinhadas.
  const words = useQuery({ queryKey: ['words'], queryFn: () => window.api.words.list(), staleTime: 0 })
  const fresh = useMemo(() => new Set((words.data ?? []).filter((w) => !w.learned).map((w) => wordKey(w.word))), [words.data])
  const mark = (token: string) => (fresh.has(wordKey(bareWord(token))) ? 'underline decoration-accent decoration-2 underline-offset-4' : '')

  const [active, setActive] = useState(-1)
  const [repeat, setRepeat] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [translated, setTranslated] = useState(false)
  // Voltou à aula no meio de uma tradução: já mostra o que está chegando.
  if (progress && !translated) setTranslated(true)
  const [mining, setMining] = useState(false)
  const [redoing, setRedoing] = useState(false)
  // O que ler junto: o original, os dois ou só o português (vale quando a tradução está ligada).
  const [view, setView] = useState<'both' | 'pt' | 'original'>(() => {
    const saved = localStorage.getItem('readAlong.view')
    return saved === 'pt' || saved === 'original' ? saved : 'both'
  })
  const [mined, setMined] = useState<MinedWord | null>(null)
  const [dictation, setDictation] = useState(false)
  const [range, setRange] = useState<Range | null>(null)
  const [practice, setPractice] = useState(0)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<ReturnType<typeof checkDictation> | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  /** Fim do trecho que o ditado está tocando: o áudio para ali. */
  const stopAt = useRef<number | null>(null)

  const lines: ReadAlongLine[] = data.data?.lines ?? []
  const timed = lines.filter((l): l is TimedLine => l.start !== null && l.end !== null)
  const sentence = timed[Math.min(practice, timed.length - 1)]
  const [part, setPart] = useState<WordRange | null>(null)
  const target = sentence && slicePhrase(sentence, part)

  // Acompanha o áudio; no fim da frase (ou do trecho) volta, se a repetição estiver ligada.
  useEffect(() => {
    const timer = setInterval(() => {
      const video = videoRef.current
      const all = data.data?.lines
      if (!video || !all) return
      const time = video.currentTime
      if (stopAt.current !== null && time >= stopAt.current) {
        video.pause()
        stopAt.current = null
      }
      const loop = range ?? (repeat && active >= 0 ? { from: active, to: active } : null)
      const start = loop && all[loop.from]?.start
      const end = loop && all[loop.to]?.end
      if (!video.paused && typeof start === 'number' && typeof end === 'number' && time >= end - 0.05) {
        video.currentTime = start
        return
      }
      setActive(currentLine(all, time))
    }, 100)
    return () => clearInterval(timer)
  }, [data.data, videoRef, repeat, range, active])

  // Rola só a lista (não a página) para a frase atual ficar no meio.
  useEffect(() => {
    const list = listRef.current
    const item = list?.children[active] as HTMLElement | undefined
    if (list && item) list.scrollTo({ top: item.offsetTop - list.clientHeight / 2 + item.clientHeight / 2, behavior: 'smooth' })
  }, [active])

  const play = (sec: number, until: number | null = null) => {
    const video = videoRef.current
    if (!video) return
    // O ditado para antes do fim do arquivo, senão o player passa para a próxima aula.
    stopAt.current = until === null ? null : Math.min(until, (video.duration || Infinity) - 0.25)
    video.currentTime = sec
    video.play().catch(() => {})
  }

  const select = (index: number, shift: boolean) => {
    const line = lines[index]
    if (line.start === null) return
    // Shift+clique marca do trecho atual até aqui (repetição A-B).
    if (shift && active >= 0 && active !== index) {
      const next = { from: Math.min(active, index), to: Math.max(active, index) }
      setRange(next)
      setActive(next.from)
      play(lines[next.from].start ?? line.start)
      return
    }
    setRange(null)
    setActive(index)
    play(line.start)
  }

  const goPractice = (index: number) => {
    const line = timed[index]
    if (!line) return
    setPractice(index)
    setPart(null)
    setTyped('')
    setResult(null)
    play(line.start!, line.end)
  }

  if (data.isPending) return <Loader2 className="mx-auto my-6 animate-spin text-muted" />
  if (data.isError) return <p className="py-3 text-sm text-red-400">{errorMessage(data.error)}</p>

  const { timing, options, selected, mismatch, pasted, online } = data.data
  const searchToggle = (
    <button type="button" aria-expanded={searching} onClick={() => setSearching((v) => !v)} className={toggle(searching)}>
      <Search size={13} /> Buscar letra
    </button>
  )
  const searchBox = searching && (
    <LyricsSearch
      lessonId={lessonId}
      title={title}
      onUsed={(result) => {
        setSearching(false)
        setRange(null)
        setPractice(0)
        toast(result.synced ? 'Letra sincronizada aplicada' : 'Letra aplicada; os horários vêm da transcrição', 'success')
        void queryClient.invalidateQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey: ['read-along-translations', lessonId] }))
      }}
    />
  )
  if (!timing) {
    return (
      <div className="space-y-2 py-4 text-center text-sm">
        <p className="text-muted">Para ler junto, a aula precisa de uma legenda ou transcrição: é dela que vêm os horários de cada frase.</p>
        <div>{languagePicker}</div>
        <div>{searchToggle}</div>
        <div className="text-left">{searchBox}</div>
        <Button
          onClick={() => transcribe.mutate(undefined, { onSuccess: () => toast('Transcrição na fila', 'success') })}
          disabled={transcribe.isPending || job !== undefined}
        >
          <Mic size={16} /> {job ? `Transcrevendo… ${Math.round(job.progress * 100)}%` : 'Transcrever esta aula'}
        </Button>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={big}
          onClick={() => {
            localStorage.setItem('readAlong.big', big ? '0' : '1')
            setBig(!big)
          }}
          className={toggle(big)}
        >
          <MicVocal size={13} /> Modo letra
        </button>
        <button type="button" aria-pressed={repeat} onClick={() => setRepeat((v) => !v)} className={toggle(repeat)}>
          <Repeat size={13} /> Repetir frase
        </button>
        <button type="button" aria-pressed={hidden} onClick={() => setHidden((v) => !v)} className={toggle(hidden)}>
          <EyeOff size={13} /> Esconder texto
        </button>
        <button
          type="button"
          aria-pressed={translated}
          disabled={running}
          onClick={() => {
            setTranslated((v) => !v)
            if (!translated && translations.data?.some((t) => t === null)) translate.mutate({ redo: false })
          }}
          className={toggle(translated)}
        >
          {running ? <Loader2 size={13} className="animate-spin" /> : <Languages size={13} />} {running ? `Traduzindo… ${percent}%` : 'Tradução por IA'}
        </button>
        {translated && !running && translations.data?.some((t) => t !== null) && (
          <button type="button" title="Traduz tudo de novo, escolhendo a IA" aria-expanded={redoing} onClick={() => setRedoing((v) => !v)} className={toggle(redoing)}>
            <RefreshCw size={13} /> Refazer tradução
          </button>
        )}
        <button
          type="button"
          aria-pressed={mining}
          onClick={() => {
            setMining((v) => !v)
            setMined(null)
          }}
          className={toggle(mining)}
        >
          <Pickaxe size={13} /> Minerar palavras
        </button>
        <button
          type="button"
          aria-pressed={shadowing}
          disabled={!timed.length}
          onClick={() => {
            stopAt.current = null
            setRange(null)
            setRepeat(false)
            setDictation(false)
            setPractice(Math.max(0, timed.indexOf(lines[active] as TimedLine)))
            setShadowing((v) => !v)
          }}
          className={toggle(shadowing)}
        >
          <MicVocal size={13} /> Shadowing
        </button>
        <button
          type="button"
          aria-pressed={dictation}
          onClick={() => {
            stopAt.current = null
            setShadowing(false)
            setRange(null)
            setRepeat(false)
            setDictation((v) => !v)
            setPart(null)
            setPractice(Math.max(0, timed.indexOf(lines[active] as TimedLine)))
            setTyped('')
            setResult(null)
          }}
          className={toggle(dictation)}
        >
          <PencilLine size={13} /> Ditado
        </button>
        {range && (
          <button type="button" onClick={() => setRange(null)} className={toggle(true)}>
            Repetindo {formatClock(lines[range.from]?.start ?? 0)}–{formatClock(lines[range.to]?.end ?? 0)} · parar
          </button>
        )}
        <label className="ml-auto flex min-w-0 items-center gap-2 text-xs text-muted">
          Texto
          <select
            value={selected ?? ''}
            onChange={(e) => choose.mutate(e.target.value || null)}
            className="max-w-64 min-w-0 rounded-md border border-border bg-surface px-2 py-1.5 text-text"
          >
            <option value="">{timing === 'lyrics' && selected === null ? 'Letra sincronizada (.lrc)' : timing === 'transcript' ? 'Transcrição da fala' : 'Legenda'}</option>
            {pasted && <option value=":pasted">Texto colado</option>}
            {online && <option value=":online">Letra da internet</option>}
            {options.map((o) => (
              <option key={o.relPath} value={o.relPath}>
                {o.relPath}
              </option>
            ))}
          </select>
        </label>
        {searchToggle}
        <button type="button" aria-expanded={pasting !== null} onClick={() => setPasting((v) => (v === null ? (pasted ?? '') : null))} className={toggle(pasting !== null)}>
          Colar letra
        </button>
      </div>
      {pasting !== null && (
        <form
          className="mb-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            paste.mutate(pasting)
          }}
        >
          <TextArea
            autoFocus
            value={pasting}
            onChange={(e) => setPasting(e.target.value)}
            rows={8}
            aria-label="Letra ou texto"
            placeholder="Cole aqui a letra oficial, um verso por linha, incluindo as repetições do refrão"
            className="w-full"
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={paste.isPending || (!pasting.trim() && !pasted)}>
              {pasting.trim() || !pasted ? 'Usar este texto' : 'Apagar texto colado'}
            </Button>
            <a
              href={lyricsSearchUrl(title)}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-accent underline"
            >
              Procurar a letra no letras.mus.br
            </a>
          </div>
        </form>
      )}
      {mismatch && (
        <p className="mb-2 text-xs text-muted">
          Esse texto não parece ser o deste áudio; mostrando a {timing === 'transcript' ? 'transcrição' : 'legenda'}.
        </p>
      )}

      {translated && translations.data?.some((t) => t !== null) && (
        <div role="group" aria-label="Idioma do texto" className="mb-2 flex flex-wrap items-center gap-2">
          {(
            [
              ['original', 'Só original'],
              ['both', 'Os dois'],
              ['pt', 'Só português']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => {
                localStorage.setItem('readAlong.view', value)
                setView(value)
              }}
              className={toggle(view === value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {redoing && !running && (
        <RedoTranslation
          onCancel={() => setRedoing(false)}
          onRedo={(provider) => {
            setRedoing(false)
            translate.mutate({ redo: true, provider })
          }}
        />
      )}

      {running && (
        <div className="mb-2">
          <progress aria-label="Andamento da tradução" value={percent} max={100} className="h-1.5 w-full accent-accent" />
          <p className="text-xs text-muted">
            {progress ? `Traduzindo com ${AI_PROVIDERS[progress.provider].label}. ` : ''}
            {progress?.total ? `${progress.done} de ${progress.total} frases. ` : ''}
            A IA traduz em blocos, então o número avança aos saltos. Pode continuar usando o app.
          </p>
        </div>
      )}

      {searchBox}
      {shadowing && timed.length > 0 ? (
        <>
          <div className="mb-1">{languagePicker}</div>
          <ShadowingPanel
            lines={timed}
            first={practice}
            language={language}
            videoRef={videoRef}
            renderLine={(line) => {
              const translation = translated ? translations.data?.[lines.findIndex((l) => l.start === line.start || (l.start !== null && l.end !== null && line.start >= l.start && line.end <= l.end))] : null
              return (
                <>
                  <span className={hidden ? 'blur-sm hover:blur-none' : ''}>
                    {line.text.split(' ').map((token, n) => (
                      <span key={n}>
                        {n > 0 && ' '}
                        <span className={mark(token)}>{token}</span>
                      </span>
                    ))}
                  </span>
                  {translation && <span className="mt-0.5 block text-sm opacity-75">{translation}</span>}
                </>
              )
            }}
          />
        </>
      ) : dictation && target ? (
        <div className="space-y-3 py-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">
            Frase
            {/* Só número e horário: o texto entregaria o ditado. */}
            <select
              value={Math.min(practice, timed.length - 1)}
              onChange={(e) => goPractice(Number(e.target.value))}
              aria-label="Escolher frase"
              className="rounded-md border border-border bg-surface px-2 py-1 text-text"
            >
              {timed.map((l, i) => (
                <option key={i} value={i}>
                  {i + 1} · {formatClock(l.start)}
                </option>
              ))}
            </select>
            de {timed.length}
          </label>
          <PhrasePicker
            key={practice}
            text={sentence.text}
            range={part}
            onChange={(range) => {
              setPart(range)
              setTyped('')
              setResult(null)
              const next = slicePhrase(sentence, range)
              play(next.start, next.end)
            }}
          />
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setResult(checkDictation(target.text, typed))
            }}
          >
            <Button type="button" onClick={() => play(target.start!, target.end)}>
              <Ear size={16} /> Ouvir
            </Button>
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Escreva o que você ouviu" aria-label="Ditado" className="min-w-48 flex-1" />
            <Button type="submit" disabled={!typed.trim()}>
              Conferir
            </Button>
          </form>
          {result && (
            <p className="text-sm select-text" role="status">
              <span className="mr-2 font-medium">{result.percent}%</span>
              <span className="mr-2 text-xs text-muted">
                {result.words.filter((w) => w.ok).length} de {result.words.length} palavras
              </span>
              {result.words.map((w, i) => (
                <span key={i} className={w.ok ? 'text-green-400' : 'text-red-400 underline'}>
                  {w.text}{' '}
                </span>
              ))}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" onClick={() => goPractice(practice - 1)} disabled={practice <= 0}>
              Anterior
            </Button>
            <Button type="button" onClick={() => goPractice(practice + 1)} disabled={practice >= timed.length - 1}>
              Próxima
            </Button>
          </div>
        </div>
      ) : (
        <>
          {mined && <MineWordForm key={`${mined.word}:${mined.sentence}`} mined={mined} lessonId={lessonId} onClose={() => setMined(null)} />}
          <ol ref={listRef} className={`relative overflow-y-auto pr-1 ${big ? 'h-[60vh] space-y-3 py-[22vh] text-center text-xl' : 'max-h-[50vh] space-y-0.5'}`}>
            {lines.map((line, i) => {
              const inRange = range !== null && i >= range.from && i <= range.to
              const translation = translations.data?.[i] ?? null
              const row = `group w-full rounded-md px-3 py-2 text-left leading-relaxed ${
                i === active ? (big ? 'text-3xl font-semibold text-text' : 'bg-accent-soft text-text') : inRange ? 'bg-surface-2' : big ? 'text-muted/60' : 'text-muted'
              }`
              const blur = hidden ? 'blur-sm group-hover:blur-none group-focus-within:blur-none group-focus-visible:blur-none' : ''
              // Só português: a tradução ocupa o lugar do original (que fica enquanto ela não chega).
              const onlyPt = translated && view === 'pt' && Boolean(translation)
              const below = translated && view !== 'original' && translation && <span className={onlyPt ? `block ${blur}` : 'mt-0.5 block text-sm opacity-75'}>{translation}</span>
              return (
                <li key={i}>
                  {mining ? (
                    // Minerando, cada palavra é um botão; ouvir a frase fica no botão ao lado.
                    <div aria-current={i === active} className={`flex gap-2 ${row}`}>
                      <button type="button" disabled={line.start === null} onClick={(e) => select(i, e.shiftKey)} aria-label="Ouvir frase" className="mt-1 shrink-0 text-accent disabled:opacity-30">
                        <Play size={14} />
                      </button>
                      <span className="min-w-0">
                        <span className={blur}>
                          {line.text.split(/\s+/).map((token, n) => (
                            <span key={n}>
                              {bareWord(token) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    videoRef.current?.pause()
                                    setMined({ word: bareWord(token), sentence: line.text, translation, timestampSec: line.start })
                                  }}
                                  className={`rounded hover:bg-accent hover:text-on-accent ${mark(token)}`}
                                >
                                  {token}
                                </button>
                              ) : (
                                token
                              )}{' '}
                            </span>
                          ))}
                        </span>
                        {below}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={line.start === null}
                      aria-current={i === active}
                      onClick={(e) => select(i, e.shiftKey)}
                      className={`disabled:opacity-50 enabled:hover:bg-surface-2 ${row}`}
                    >
                      {!onlyPt && (
                        <span className={blur}>
                          {line.text.split(' ').map((token, n) => (
                            <span key={n}>
                              {n > 0 && ' '}
                              <span className={mark(token)}>{token}</span>
                            </span>
                          ))}
                        </span>
                      )}
                      {below}
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
          <p className="mt-2 text-[11px] text-muted">Clique numa frase para ouvir. Shift+clique em outra repete o trecho entre as duas.</p>
        </>
      )}
    </div>
  )
}
