import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Highlighter, Loader2, MoveHorizontal, NotebookPen, Search, Trash2, ZoomIn, ZoomOut, BookA, Palette } from 'lucide-react'
import { bareWord, sentenceAround } from '@shared/readAlong'
import { MineWordForm } from '../player/MineWordForm'
import { RichEditor } from '../RichEditor'
import { RichText } from '../RichText'
import { HIGHLIGHT_COLORS, mergeRects, noteComment, quoteBlock, type HighlightColor, type PdfHighlight, type PdfRect, type PdfRef } from '@shared/pdf'
import { errorMessage, queryKeys } from '../../lib/api'
import { nextZoom, openPdf, PDF_TO_CSS, searchable } from '../../lib/pdf'
import { useToast } from '../Toast'
import { PdfPage } from './PdfPage'
import { ColorPicker } from './ColorPicker'

/** O que a página de fora pode pedir ao leitor (ir para uma página a partir de uma anotação ou da conversa). */
export interface PdfController {
  goTo(page: number): void
  page(): number
  /** Leva até o grifo de uma anotação (`n12`) ou um grifo (`g5`). */
  focus(target: string): void
}

type Popover =
  | { kind: 'selection'; page: number; rects: PdfRect[]; text: string; sentence: string; x: number; y: number }
  | { kind: 'meaning'; word: string; sentence: string; page: number; x: number; y: number }
  | { kind: 'highlight'; highlight: PdfHighlight; x: number; y: number }
  | { kind: 'note'; page: number; quote: string; highlight: { rects: PdfRect[] } | null; x: number; y: number }

/** Frase da página em que a seleção começa (cada linha da camada de texto é um elemento à parte). */
function contextSentence(range: Range, pageEl: HTMLElement): string {
  const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT)
  let text = ''
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node === range.startContainer) offset = text.length + range.startOffset
    text += `${node.textContent} `
  }
  return sentenceAround(text, offset).replace(/\s+/g, ' ').slice(0, 600)
}

const highlightsKey = (ref: PdfRef) => ['pdf-highlights', ref.lessonId, ref.assetPath] as const

/** Retângulos da seleção dentro de uma página, em fração do tamanho dela. */
function selectionRects(range: Range, pageEl: HTMLElement): PdfRect[] {
  const box = pageEl.getBoundingClientRect()
  const rects: PdfRect[] = []
  for (const r of range.getClientRects()) {
    const left = Math.max(r.left, box.left)
    const right = Math.min(r.right, box.right)
    const top = Math.max(r.top, box.top)
    const bottom = Math.min(r.bottom, box.bottom)
    if (right - left < 1 || bottom - top < 1) continue
    rects.push({ x: (left - box.left) / box.width, y: (top - box.top) / box.height, w: (right - left) / box.width, h: (bottom - top) / box.height })
  }
  return mergeRects(rects)
}

/**
 * Leitor de PDF do app: páginas em sequência, zoom, busca no texto, grifos coloridos e anotações por página.
 * O arquivo do curso nunca é alterado: grifos e notas ficam no banco.
 */
export function PdfReader({ url, pdfRef, initialPage = 1, focus = null, onPageChange, onReachEnd, controllerRef, className = '' }: {
  url: string
  pdfRef: PdfRef
  initialPage?: number
  focus?: string | null
  onPageChange?: (page: number, total: number) => void
  /** Chamado uma vez quando a última página aparece. */
  onReachEnd?: () => void
  controllerRef?: RefObject<PdfController | null>
  className?: string
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [base, setBase] = useState<{ w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(true)
  const [current, setCurrent] = useState(Math.max(1, initialPage))
  const [pageInput, setPageInput] = useState(String(Math.max(1, initialPage)))
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<number[] | null>(null)
  const [popover, setPopover] = useState<Popover | null>(null)
  const [noteText, setNoteText] = useState('')
  /** Comentário do grifo sob o mouse. */
  /** Grifo aonde ir (vindo de um link) e o que está em destaque ao chegar. */
  const [target, setTarget] = useState(focus)
  const [flash, setFlash] = useState<number | null>(null)
  const [hover, setHover] = useState<{ comment: string; x: number; y: number } | null>(null)
  const [custom, setCustom] = useState(false)
  const [deleting, setDeleting] = useState(false)
  /** Grifo com anotação esperando a escolha: apagar só ele ou os dois. */
  const [removing, setRemoving] = useState<number | null>(null)
  const pageTexts = useRef<Map<number, string>>(new Map())
  const reachedEnd = useRef(false)
  const anchor = useRef<{ page: number; offset: number } | null>(null)

  const highlights = useQuery({
    queryKey: highlightsKey(pdfRef),
    queryFn: () => window.api.pdf.highlights(pdfRef.lessonId, pdfRef.assetPath)
  })
  const notes = useQuery({ queryKey: queryKeys.notes(pdfRef.lessonId), queryFn: () => window.api.notes.list(pdfRef.lessonId) })
  /** Anotações já feitas sobre um trecho desta página. */
  const notesOn = (page: number, quote: string) =>
    (notes.data ?? []).flatMap((n) => {
      const comment = n.page === page && n.assetPath === pdfRef.assetPath ? noteComment(n.body, quote) : null
      return comment === null ? [] : [{ id: n.id, comment }]
    })
  const byPage = useMemo(() => {
    const map = new Map<number, PdfHighlight[]>()
    for (const h of highlights.data ?? []) map.set(h.page, [...(map.get(h.page) ?? []), h])
    return map
  }, [highlights.data])

  // Abre o documento.
  useEffect(() => {
    const task = openPdf(url)
    let alive = true
    task.promise
      .then(async (d) => {
        const first = await d.getPage(1)
        const vp = first.getViewport({ scale: 1 })
        if (!alive) return
        setBase({ w: vp.width, h: vp.height })
        setDoc(d)
      })
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
      void task.destroy()
    }
  }, [url])

  const total = doc?.numPages ?? 0
  const scale = zoom * PDF_TO_CSS

  /** O ponto no alto da tela, para o zoom não mudar o lugar de leitura. */
  const topAnchor = () => {
    const el = scrollRef.current!
    let top: HTMLElement | null = null
    for (const node of el.querySelectorAll<HTMLElement>('[data-page]')) {
      if (node.offsetTop > el.scrollTop + 12) break
      top = node
    }
    return top ? { page: Number(top.dataset.page), offset: (el.scrollTop + 12 - top.offsetTop) / top.offsetHeight } : null
  }

  // Ajustar à largura: recalcula quando o leitor muda de tamanho.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !base || !fit) return
    const apply = () => {
      const next = Math.min(3, Math.max(0.3, (el.clientWidth - 40) / (base.w * PDF_TO_CSS)))
      const at = topAnchor()
      setZoom((z) => {
        if (z !== next) anchor.current = at
        return next
      })
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(el)
    return () => observer.disconnect()
  }, [base, fit])

  const pageEl = useCallback((n: number) => scrollRef.current?.querySelector<HTMLElement>(`[data-page="${n}"]`) ?? null, [])

  const goTo = useCallback(
    (n: number) => {
      const target = pageEl(Math.min(Math.max(1, n), total || 1))
      const el = scrollRef.current
      if (target && el) el.scrollTop = target.offsetTop - 12
    },
    [pageEl, total]
  )

  // Abre na página pedida (última lida ou a da anotação).
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (!doc || opened.current) return
    opened.current = true
    goTo(initialPage)
  }, [doc, goTo, initialPage])

  // Mudou o zoom: mantém o mesmo ponto da mesma página na tela.
  useLayoutEffect(() => {
    const a = anchor.current
    const el = scrollRef.current
    const target = a && pageEl(a.page)
    if (a && el && target) el.scrollTop = target.offsetTop + a.offset * target.offsetHeight - 12
    anchor.current = null
  }, [scale, pageEl])

  const changeZoom = (next: number, keepFit = false) => {
    const el = scrollRef.current
    const target = pageEl(current)
    if (el && target) anchor.current = { page: current, offset: Math.max(0, (el.scrollTop + 12 - target.offsetTop) / target.offsetHeight) }
    setFit(keepFit)
    if (!keepFit) setZoom(next)
  }

  // Página atual: a que ocupa o terço de cima da área visível.
  const onScroll = () => {
    const el = scrollRef.current
    if (!el || !total) return
    const line = el.scrollTop + el.clientHeight * 0.35
    let page = 1
    for (const node of el.querySelectorAll<HTMLElement>('[data-page]')) {
      if (node.offsetTop <= line) page = Number(node.dataset.page)
      else break
    }
    if (page !== current) {
      setCurrent(page)
      setPageInput(String(page))
    }
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    if ((page === total || atBottom) && !reachedEnd.current && opened.current) {
      reachedEnd.current = true
      onReachEnd?.()
    }
    // As caixas de digitar rolam junto com a página e ficam abertas: focar o campo já rola a tela quando a
    // janela é pequena, e fechá-las aí sumia com a caixa assim que ela abria.
    if (popover && popover.kind !== 'note' && popover.kind !== 'meaning') setPopover(null)
  }

  useEffect(() => {
    if (total) onPageChange?.(current, total)
  }, [current, total, onPageChange])

  useEffect(() => {
    if (!controllerRef) return
    controllerRef.current = { goTo, page: () => current, focus: setTarget }
  }, [controllerRef, goTo, current])

  // Ir até o grifo: repete se o zoom ou os dados chegarem depois, e o destaque some em seguida.
  useEffect(() => {
    if (!target || !doc || !highlights.data || !notes.data) return
    const id = Number(target.slice(1))
    const note = target.startsWith('n') ? notes.data.find((n) => n.id === id) : null
    const hit = highlights.data.find((h) => (note ? h.page === note.page && noteComment(note.body, h.text) !== null : target.startsWith('g') && h.id === id))
    const el = scrollRef.current
    const node = hit && pageEl(hit.page)
    const scroll = () => {
      if (!el || !node || !hit) return
      el.scrollTop = node.offsetTop + (hit.rects[0]?.y ?? 0) * node.offsetHeight - el.clientHeight / 3
      setFlash(hit.id)
    }
    const frame = requestAnimationFrame(scroll)
    const done = setTimeout(() => {
      setTarget(null)
      setFlash(null)
    }, 2500)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(done)
    }
  }, [target, doc, scale, highlights.data, notes.data, pageEl])

  // ── Busca ──
  const pageText = useCallback(
    async (n: number) => {
      const cached = pageTexts.current.get(n)
      if (cached !== undefined || !doc) return cached ?? ''
      const content = await (await doc.getPage(n)).getTextContent()
      const text = searchable(content.items.map((i) => ('str' in i ? i.str : '')).join(' '))
      pageTexts.current.set(n, text)
      return text
    },
    [doc]
  )

  const runSearch = async (dir: 1 | -1) => {
    const q = searchable(query.trim())
    if (!doc || q.length < 2) return
    let list = hits
    if (!list) {
      list = []
      for (let n = 1; n <= total; n++) if ((await pageText(n)).includes(q)) list.push(n)
      setHits(list)
    }
    if (!list.length) return
    const next = dir > 0 ? (list.find((n) => n > current) ?? list[0]) : ([...list].reverse().find((n) => n < current) ?? list.at(-1)!)
    goTo(next)
  }

  // ── Seleção, grifos e anotações ──
  // Canto esquerdo do menu: um pouco antes do ponto, sempre dentro da área visível (menu e caixa têm até ~340 px).
  const position = (clientX: number, clientY: number) => {
    const el = scrollRef.current!
    const box = el.getBoundingClientRect()
    const x = clientX - box.left + el.scrollLeft - 120
    return { x: Math.max(el.scrollLeft + 8, Math.min(x, el.scrollLeft + el.clientWidth - 348)), y: clientY - box.top + el.scrollTop }
  }

  // O menu sempre nasce inteiro dentro da parte visível: cortado, rolar para alcançá-lo o fecharia. O tamanho
  // muda depois de abrir (cores, tradução que chega), por isso o ResizeObserver.
  const popoverRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = popoverRef.current
    const el = scrollRef.current
    if (!popover || !node || !el) return
    const place = () => {
      const box = el.getBoundingClientRect()
      const bottom = Math.min(box.bottom, window.innerHeight) - box.top + el.scrollTop
      const right = Math.min(box.right, window.innerWidth) - box.left + el.scrollLeft
      node.style.top = `${Math.max(el.scrollTop + 4, Math.min(popover.y + 8, bottom - node.offsetHeight - 8))}px`
      node.style.left = `${Math.max(el.scrollLeft + 4, Math.min(popover.x, right - node.offsetWidth - 8))}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(node)
    return () => observer.disconnect()
  }, [popover])

  const highlightAt = (pageNode: HTMLElement, e: React.MouseEvent) => {
    const box = pageNode.getBoundingClientRect()
    const fx = (e.clientX - box.left) / box.width
    const fy = (e.clientY - box.top) / box.height
    return (byPage.get(Number(pageNode.dataset.page)) ?? []).find((h) => h.rects.some((r) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h))
  }

  const onMouseMove = (e: React.MouseEvent) => {
    const pageNode = (e.target as HTMLElement).closest<HTMLElement>('[data-page]')
    const hit = !popover && !e.buttons && pageNode ? highlightAt(pageNode, e) : undefined
    const comment = hit ? notesOn(hit.page, hit.text).map((n) => n.comment).filter(Boolean).join('\n\n') : ''
    if (!comment) return setHover(null)
    // Parado no mesmo grifo, a caixa não anda junto com o mouse.
    setHover((current) => (current?.comment === comment ? current : { comment, ...position(e.clientX, e.clientY) }))
  }

  const onMouseUp = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-popover]')) return
    const selection = window.getSelection()
    // Selecionar dentro da caixa e soltar o mouse fora dela não fecha nada.
    if (selection?.anchorNode?.parentElement?.closest('[data-popover]') && !selection.isCollapsed) return
    if (selection && !selection.isCollapsed && selection.rangeCount) {
      const range = selection.getRangeAt(0)
      const pageNode = (range.startContainer.parentElement ?? null)?.closest<HTMLElement>('[data-page]')
      if (!pageNode || !scrollRef.current?.contains(pageNode)) return
      const rects = selectionRects(range, pageNode)
      const text = selection.toString().replace(/\s+/g, ' ').trim()
      if (!rects.length || !text) return
      const last = range.getClientRects()[range.getClientRects().length - 1]
      setPopover({ kind: 'selection', page: Number(pageNode.dataset.page), rects, text, sentence: contextSentence(range, pageNode), ...position(last?.right ?? e.clientX, last?.bottom ?? e.clientY) })
      return
    }
    // Clique sem seleção: em cima de um grifo, abre as opções dele.
    const pageNode = (e.target as HTMLElement).closest<HTMLElement>('[data-page]')
    if (!pageNode) return setPopover(null)
    setRemoving(null)
    setHover(null)
    const hit = highlightAt(pageNode, e)
    setPopover(hit ? { kind: 'highlight', highlight: hit, ...position(e.clientX, e.clientY) } : null)
  }

  const refreshHighlights = () => queryClient.invalidateQueries({ queryKey: highlightsKey(pdfRef) })

  const addHighlight = async (page: number, rects: PdfRect[], text: string, color: HighlightColor) => {
    try {
      await window.api.pdf.createHighlight({ ...pdfRef, page, rects, text, color })
      window.getSelection()?.removeAllRanges()
      await refreshHighlights()
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }

  // O que foi escrito e não salvo volta ao reabrir a caixa: um clique fora não apaga nada.
  const draftKey = (page: number, quote: string) => `pdfDraft:${pdfRef.lessonId}:${pdfRef.assetPath}:${page}:${quote}`
  const writeNote = (value: string) => {
    setNoteText(value)
    if (popover?.kind === 'note') sessionStorage.setItem(draftKey(popover.page, popover.quote), value)
  }
  const dropDraft = () => {
    if (popover?.kind === 'note') sessionStorage.removeItem(draftKey(popover.page, popover.quote))
  }

  /** Abre a caixa de anotação; se o trecho já tem uma, abre para editar (não cria outra igual). */
  const openNote = (page: number, quote: string, highlight: { rects: PdfRect[] } | null, x: number, y: number) => {
    const saved = notesOn(page, quote).map((n) => n.comment).filter(Boolean).join('\n\n')
    setNoteText(sessionStorage.getItem(draftKey(page, quote)) ?? saved)
    setDeleting(false)
    setPopover({ kind: 'note', page, quote, highlight, x, y })
  }

  const closeNote = async (message: string) => {
    dropDraft()
    window.getSelection()?.removeAllRanges()
    setPopover(null)
    setNoteText('')
    await Promise.all([refreshHighlights(), queryClient.invalidateQueries({ queryKey: ['notes'] }), queryClient.invalidateQueries({ queryKey: queryKeys.notes(pdfRef.lessonId) })])
    toast(message)
  }

  const saveNote = async () => {
    if (popover?.kind !== 'note') return
    const [first, ...repeated] = notesOn(popover.page, popover.quote)
    const body = [quoteBlock(popover.quote), noteText.trim()].filter(Boolean).join('\n\n')
    if (!body) return
    try {
      // Só grifa se o trecho ainda não estiver grifado.
      const marked = (byPage.get(popover.page) ?? []).some((h) => h.text === popover.quote)
      if (popover.highlight && !marked) await window.api.pdf.createHighlight({ ...pdfRef, page: popover.page, rects: popover.highlight.rects, text: popover.quote, color: 'yellow' })
      if (first) {
        await window.api.notes.update(first.id, body)
        // O texto das repetidas já veio junto para a caixa.
        for (const n of repeated) await window.api.notes.delete(n.id)
      } else await window.api.notes.create({ lessonId: pdfRef.lessonId, timestampSec: null, page: popover.page, assetPath: pdfRef.assetPath, body })
      await closeNote(`Anotação salva na página ${popover.page}`)
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }

  const deleteNotes = async () => {
    if (popover?.kind !== 'note') return
    try {
      for (const n of notesOn(popover.page, popover.quote)) await window.api.notes.delete(n.id)
      await closeNote('Anotação excluída')
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }

  const removeMark = async (highlight: PdfHighlight, withNotes: boolean) => {
    try {
      if (withNotes) for (const n of notesOn(highlight.page, highlight.text)) await window.api.notes.delete(n.id)
      await window.api.pdf.deleteHighlight(highlight.id)
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
    setRemoving(null)
    setPopover(null)
    await Promise.all([refreshHighlights(), queryClient.invalidateQueries({ queryKey: ['notes'] }), queryClient.invalidateQueries({ queryKey: queryKeys.notes(pdfRef.lessonId) })])
    if (withNotes) toast('Grifo e anotação excluídos')
  }

  const recolor = async (id: number, color: HighlightColor) => {
    await window.api.pdf.setHighlightColor(id, color).catch((e) => toast(errorMessage(e), 'error'))
    setPopover(null)
    void refreshHighlights()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      document.getElementById(`pdf-search-${pdfRef.lessonId}`)?.focus()
    } else if (!typing && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      // Com o áudio tocando ao lado, a seta é só do PDF (não avança o áudio).
      e.stopPropagation()
      goTo(current + (e.key === 'ArrowRight' ? 1 : -1))
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.stopPropagation() // rola a página em vez de mexer no volume do player
    } else if (e.key === 'Escape' && popover) {
      e.stopPropagation()
      setPopover(null)
    }
  }

  if (error) return <p className="rounded-xl border border-border bg-surface p-6 text-sm text-red-400">Não foi possível abrir o PDF: {error}</p>

  const btn = 'grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40'

  return (
    <div className={`flex flex-col overflow-hidden rounded-xl border border-border bg-surface ${className}`} onKeyDown={onKeyDown}>
      <div role="toolbar" aria-label="Leitor de PDF" className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5 text-sm">
        <button type="button" className={btn} onClick={() => goTo(current - 1)} disabled={current <= 1} aria-label="Página anterior">
          <ChevronLeft size={16} />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const n = Number(pageInput)
            if (Number.isInteger(n)) goTo(n)
          }}
          className="flex items-center gap-1"
        >
          <input
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
            onBlur={() => setPageInput(String(current))}
            aria-label="Página"
            className="h-7 w-12 rounded border border-border bg-bg px-1 text-center tabular-nums"
          />
          <span className="text-muted tabular-nums">de {total || '…'}</span>
        </form>
        <button type="button" className={btn} onClick={() => goTo(current + 1)} disabled={!total || current >= total} aria-label="Próxima página">
          <ChevronRight size={16} />
        </button>

        <span className="mx-1 h-5 w-px bg-border" />
        <button type="button" className={btn} onClick={() => changeZoom(nextZoom(zoom, -1))} aria-label="Diminuir zoom">
          <ZoomOut size={16} />
        </button>
        <span className="w-12 text-center text-muted tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" className={btn} onClick={() => changeZoom(nextZoom(zoom, 1))} aria-label="Aumentar zoom">
          <ZoomIn size={16} />
        </button>
        <button type="button" className={`${btn} ${fit ? 'text-accent' : ''}`} onClick={() => changeZoom(zoom, true)} aria-label="Ajustar à largura" aria-pressed={fit}>
          <MoveHorizontal size={16} />
        </button>

        <form
          className="ml-auto flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch(1)
          }}
        >
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted" />
            <input
              id={`pdf-search-${pdfRef.lessonId}`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setHits(null)
              }}
              placeholder="Buscar no PDF"
              aria-label="Buscar no PDF"
              className="h-7 w-44 rounded border border-border bg-bg pr-2 pl-7"
            />
          </div>
          <button type="button" className={btn} onClick={() => void runSearch(-1)} disabled={query.trim().length < 2} aria-label="Resultado anterior">
            <ChevronUp size={16} />
          </button>
          <button type="submit" className={btn} disabled={query.trim().length < 2} aria-label="Próximo resultado">
            <ChevronDown size={16} />
          </button>
          {hits && (
            <span className="text-xs text-muted" role="status">
              {hits.length ? `${hits.length} ${hits.length === 1 ? 'página' : 'páginas'}` : 'Nada encontrado'}
            </span>
          )}
        </form>
      </div>

      <div
        ref={(el) => {
          scrollRef.current = el
          setRoot(el)
        }}
        onScroll={onScroll}
        onMouseUp={onMouseUp}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setHover(null)}
        onWheel={(e) => {
          if (!e.ctrlKey) return
          e.preventDefault()
          changeZoom(nextZoom(zoom, e.deltaY < 0 ? 1 : -1))
        }}
        tabIndex={0}
        aria-label="Páginas do PDF"
        className="tk-pdf relative min-h-0 flex-1 overflow-auto bg-surface-2 p-4 outline-none"
      >
        {!doc || !base ? (
          <Loader2 className="mx-auto my-16 animate-spin text-muted" />
        ) : (
          <div className="flex flex-col gap-4">
            {Array.from({ length: total }, (_, i) => (
              <PdfPage
                key={i + 1}
                doc={doc}
                number={i + 1}
                scale={scale}
                fallbackSize={base}
                highlights={byPage.get(i + 1) ?? []}
                query={query}
                root={root}
                selectedHighlight={popover?.kind === 'highlight' ? popover.highlight.id : flash}
              />
            ))}
          </div>
        )}

        {hover && !popover && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 max-h-48 max-w-80 overflow-hidden rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm break-words text-text shadow-xl"
            style={{ left: hover.x, top: hover.y + 16 }}
          >
            <RichText styled text={hover.comment} />
          </div>
        )}

        {popover && (
          <div
            ref={popoverRef}
            data-popover
            className="absolute z-20 rounded-lg border border-border bg-surface p-1.5 text-sm text-text shadow-xl"
            style={{ left: popover.x, top: popover.y + 8 }}
            // Os botões não podem tirar a seleção do texto; no campo da anotação, o clique precisa focar.
            onMouseDown={(e) => popover.kind !== 'note' && popover.kind !== 'meaning' && (e.target as HTMLElement).tagName !== 'INPUT' && e.preventDefault()}
          >
            {popover.kind === 'selection' && (
              <div>
              <div className="flex items-center gap-1">
                <Highlighter size={14} className="mx-1 text-muted" />
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      void addHighlight(popover.page, popover.rects, popover.text, c.id)
                      setPopover(null)
                    }}
                    aria-label={`Grifar em ${c.label.toLowerCase()}`}
                    className="size-6 rounded-full border border-border"
                    style={{ background: c.swatch }}
                  />
                ))}
                <button type="button" onClick={() => setCustom((v) => !v)} aria-label="Outra cor" title="Outra cor" aria-pressed={custom} className="grid size-6 place-items-center rounded-full text-muted hover:text-text">
                  <Palette size={14} />
                </button>
                <span className="mx-1 h-5 w-px bg-border" />
                <button
                  type="button"
                  onClick={() => openNote(popover.page, popover.text, { rects: popover.rects }, popover.x, popover.y)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-surface-2"
                >
                  <NotebookPen size={14} /> Anotar
                </button>
                {/* Palavra ou expressão curta (dois cliques selecionam a palavra). */}
                {popover.text.split(' ').length <= 6 && bareWord(popover.text) && (
                  <button
                    type="button"
                    onClick={() => setPopover({ kind: 'meaning', word: bareWord(popover.text), sentence: popover.sentence, page: popover.page, x: popover.x, y: popover.y })}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-surface-2"
                  >
                    <BookA size={14} /> Significado
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(popover.text)
                    setPopover(null)
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-surface-2"
                >
                  <Copy size={14} /> Copiar
                </button>
              </div>
              {custom && (
                <ColorPicker
                  onPick={(color) => {
                    void addHighlight(popover.page, popover.rects, popover.text, color)
                    setPopover(null)
                  }}
                />
              )}
              </div>
            )}

            {popover.kind === 'meaning' && (
              <div className="w-80">
                <MineWordForm
                  key={`${popover.word}:${popover.sentence}`}
                  mined={{ word: popover.word, sentence: popover.sentence, translation: null, timestampSec: null, page: popover.page, assetPath: pdfRef.assetPath }}
                  lessonId={pdfRef.lessonId}
                  onClose={() => setPopover(null)}
                />
              </div>
            )}

            {popover.kind === 'highlight' && (
              <div>
                <div className="flex items-center gap-1">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void recolor(popover.highlight.id, c.id)}
                      aria-label={`Mudar para ${c.label.toLowerCase()}`}
                      aria-pressed={popover.highlight.color === c.id}
                      className={`size-6 rounded-full border ${popover.highlight.color === c.id ? 'border-text' : 'border-border'}`}
                      style={{ background: c.swatch }}
                    />
                  ))}
                  <button type="button" onClick={() => setCustom((v) => !v)} aria-label="Outra cor" title="Outra cor" aria-pressed={custom} className="grid size-6 place-items-center rounded-full text-muted hover:text-text">
                    <Palette size={14} />
                  </button>
                  <span className="mx-1 h-5 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() => openNote(popover.highlight.page, popover.highlight.text, null, popover.x, popover.y)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-surface-2"
                  >
                    <NotebookPen size={14} /> {notesOn(popover.highlight.page, popover.highlight.text).length ? 'Editar anotação' : 'Anotar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      // Com anotação no trecho, pergunta antes o que fazer com ela.
                      if (removing !== popover.highlight.id && notesOn(popover.highlight.page, popover.highlight.text).length) setRemoving(popover.highlight.id)
                      else void removeMark(popover.highlight, false)
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 size={14} /> {removing === popover.highlight.id ? 'Só o grifo' : 'Remover grifo'}
                  </button>
                  {removing === popover.highlight.id && (
                    <button type="button" onClick={() => void removeMark(popover.highlight, true)} className="rounded px-2 py-1 text-red-400 hover:bg-red-500/10">
                      Grifo e anotação
                    </button>
                  )}
                </div>
                {custom && <ColorPicker onPick={(color) => void recolor(popover.highlight.id, color)} />}
                {notesOn(popover.highlight.page, popover.highlight.text).map(
                  (n) =>
                    n.comment && (
                      <div key={n.id} className="mt-1.5 max-h-48 max-w-96 overflow-y-auto border-t border-border px-1 pt-1.5 text-base text-text">
                        <RichText styled text={n.comment} className="block break-words" />
                      </div>
                    )
                )}
              </div>
            )}

            {popover.kind === 'note' && (
              <div className="w-96 space-y-2 p-1">
                <p className="text-xs text-muted">Anotação na página {popover.page}</p>
                {popover.quote && <blockquote className="max-h-24 overflow-y-auto border-l-2 border-accent pl-2 text-xs text-muted">{popover.quote}</blockquote>}
                <RichEditor
                  autoFocus
                  value={noteText}
                  onChange={writeNote}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void saveNote()
                  }}
                  placeholder="Seu comentário (opcional)"
                  label="Comentário da anotação"
                  className="h-28 bg-bg text-sm"
                />
                <div className="flex justify-end gap-2">
                  {notesOn(popover.page, popover.quote).length > 0 && (
                    <button type="button" onClick={() => (deleting ? void deleteNotes() : setDeleting(true))} className="mr-auto rounded-md px-2 py-1 text-red-400 hover:bg-red-500/10">
                      {deleting ? 'Confirmar exclusão' : 'Excluir anotação'}
                    </button>
                  )}
                  <button type="button" onClick={() => (dropDraft(), setPopover(null))} className="rounded-md px-3 py-1 text-muted hover:text-text">
                    Cancelar
                  </button>
                  <button type="button" onClick={() => void saveNote()} className="rounded-md bg-accent px-3 py-1 font-medium text-on-accent hover:brightness-110">
                    Salvar anotação
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
