import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Baseline, Bold, Italic, Underline } from 'lucide-react'
import { joinStyles, splitStyles, type StyledPart, type TextStyle } from '@shared/textStyle'
import { ColorPicker } from './pdf/ColorPicker'

/** Cores que se leem tanto no tema claro quanto no escuro. */
const COLORS = [
  { color: '#ef4444', name: 'Vermelho' },
  { color: '#f97316', name: 'Laranja' },
  { color: '#22c55e', name: 'Verde' },
  { color: '#3b82f6', name: 'Azul' },
  { color: '#a855f7', name: 'Roxo' }
]

const BUTTONS = [
  { style: 'bold', label: 'Negrito', key: 'b', Icon: Bold },
  { style: 'italic', label: 'Itálico', key: 'i', Icon: Italic },
  { style: 'underline', label: 'Sublinhado', key: 'u', Icon: Underline }
] as const

/** Cor que significa "sem cor": o editor do navegador não tem como só tirar a cor. */
const NO_COLOR = '#010203'
const TAGS: Record<string, TextStyle> = { B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', U: 'underline' }

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function toHtml(value: string): string {
  const html = splitStyles(value)
    .map((part) => {
      let out = escape(part.value).replaceAll('\n', '<br>')
      for (const [tag, style] of [['i', 'italic'], ['u', 'underline'], ['b', 'bold']] as const) if (part.styles.includes(style)) out = `<${tag}>${out}</${tag}>`
      return part.color ? `<font color="${part.color}">${out}</font>` : out
    })
    .join('')
  // Sem um <br> a mais, a última linha vazia não aparece.
  return value.endsWith('\n') ? `${html}<br>` : html
}

function hex(color: string): string | undefined {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)
  const out = rgb ? `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : color.toLowerCase()
  return /^#[0-9a-f]{6}$/.test(out) && out !== NO_COLOR ? out : undefined
}

/** Lê o que está desenhado na caixa e devolve o texto com as marcas. */
function fromDom(root: HTMLElement): string {
  const parts: StyledPart[] = []
  let text = ''
  const push = (value: string, styles: TextStyle[], color?: string) => {
    parts.push({ value, styles, color })
    text += value
  }
  const walk = (node: Node, styles: TextStyle[], color?: string) => {
    if (node.nodeType === Node.TEXT_NODE) return push((node.textContent ?? '').replaceAll('\u00a0', ' '), styles, color)
    if (!(node instanceof HTMLElement)) return
    if (node.tagName === 'BR') return push('\n', [], undefined)
    if (/^(DIV|P)$/.test(node.tagName) && text && !text.endsWith('\n')) push('\n', [], undefined)
    const set = new Set(styles)
    const tag = TAGS[node.tagName]
    if (tag) set.add(tag)
    const { fontWeight, fontStyle, textDecorationLine } = node.style
    if (fontWeight) set[/bold|[6-9]00/.test(fontWeight) ? 'add' : 'delete']('bold')
    if (fontStyle) set[fontStyle === 'italic' ? 'add' : 'delete']('italic')
    if (textDecorationLine) set[textDecorationLine.includes('underline') ? 'add' : 'delete']('underline')
    const own = node.style.color || node.getAttribute('color')
    node.childNodes.forEach((child) => walk(child, [...set], own ? hex(own) : color))
  }
  root.childNodes.forEach((child) => walk(child, []))
  const out = joinStyles(parts)
  // O <br> do fim só segura a última linha.
  return root.lastChild?.nodeName === 'BR' ? out.replace(/\n$/, '') : out
}

/** Estende a seleção até as pontas das palavras: a marca no meio de uma palavra não vale. */
function wholeWords() {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const letter = /[\p{L}\p{N}]/u
  const { startContainer: a, endContainer: b } = range
  let start = range.startOffset
  let end = range.endOffset
  if (a.nodeType === Node.TEXT_NODE) while (start > 0 && letter.test(a.textContent![start - 1])) start--
  if (b.nodeType === Node.TEXT_NODE) while (end < b.textContent!.length && letter.test(b.textContent![end])) end++
  selection.setBaseAndExtent(a, start, b, end)
}

interface Props {
  value: string
  onChange: (value: string) => void
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  label: string
  placeholder?: string
  autoFocus?: boolean
  className?: string
}

/** Caixa de anotação que já mostra negrito, itálico, sublinhado e cor, sem os símbolos das marcas. */
export function RichEditor({ value, onChange, onKeyDown, label, placeholder, autoFocus, className = '' }: Props) {
  const box = useRef<HTMLDivElement>(null)
  /** Último texto lido da caixa: só redesenha quando o valor vem de fora (senão o cursor pularia). */
  const shown = useRef<string | null>(null)
  const [palette, setPalette] = useState(false)

  useLayoutEffect(() => {
    if (!box.current || value === shown.current) return
    box.current.innerHTML = toHtml(value)
    shown.current = value
  }, [value])

  useEffect(() => {
    const node = box.current
    if (!autoFocus || !node) return
    node.focus()
    window.getSelection()?.selectAllChildren(node)
    window.getSelection()?.collapseToEnd()
  }, [autoFocus])

  // Mexer nos controles de cor tira o foco: a seleção fica guardada para voltar a ela.
  const range = useRef<Range | null>(null)
  const read = () => {
    shown.current = fromDom(box.current!)
    onChange(shown.current)
  }
  const command = (name: string, argument?: string) => {
    if (document.activeElement !== box.current) {
      box.current?.focus()
      if (range.current) {
        window.getSelection()?.removeAllRanges()
        window.getSelection()?.addRange(range.current)
      }
    }
    document.execCommand('styleWithCSS', false, 'false')
    document.execCommand(name, false, argument)
  }
  const apply = (style: TextStyle) => {
    wholeWords()
    command(style)
    read()
  }
  const paint = (color: string | null) => {
    setPalette(false)
    command('foreColor', color ?? NO_COLOR)
    read()
    // Tirando a cor, redesenha para não sobrar a marca de "sem cor".
    if (!color) box.current!.innerHTML = toHtml(shown.current!)
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        {BUTTONS.map(({ style, label, key, Icon }) => (
          <button
            key={style}
            type="button"
            // Sem isto o clique tiraria o foco (e a seleção) da caixa de texto.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply(style)}
            aria-label={label}
            title={`${label} (Ctrl+${key.toUpperCase()})`}
            className="rounded-md border border-border p-1.5 text-muted hover:text-text"
          >
            <Icon size={14} />
          </button>
        ))}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPalette((v) => !v)}
          aria-label="Cor da letra"
          aria-expanded={palette}
          title="Cor da letra"
          className="rounded-md border border-border p-1.5 text-muted hover:text-text"
        >
          <Baseline size={14} />
        </button>
      </div>
      {palette && (
        <div>
          <div className="flex items-center gap-2" onMouseDown={(e) => e.preventDefault()}>
            {COLORS.map((c) => (
              <button key={c.color} type="button" onClick={() => paint(c.color)} aria-label={c.name} title={c.name} className="size-5 rounded-full" style={{ background: c.color }} />
            ))}
            <button type="button" onClick={() => paint(null)} className="text-xs text-muted hover:text-text">
              Sem cor
            </button>
          </div>
          <ColorPicker onPick={(color) => paint(color)} />
        </div>
      )}
      <div
        ref={box}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        contentEditable
        suppressContentEditableWarning
        onInput={read}
        onBlur={() => {
          const selection = window.getSelection()
          range.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
        }}
        onPaste={(e) => {
          // Só o texto: a formatação de fora não entra.
          e.preventDefault()
          command('insertText', e.clipboardData.getData('text/plain'))
        }}
        onKeyDown={(e) => {
          const button = (e.ctrlKey || e.metaKey) && BUTTONS.find((b) => b.key === e.key.toLowerCase())
          if (button) {
            e.preventDefault()
            e.stopPropagation()
            return apply(button.style)
          }
          if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
            e.preventDefault()
            command('insertLineBreak')
          }
          onKeyDown?.(e)
        }}
        className={`w-full overflow-y-auto rounded-md border border-border px-2 py-1.5 break-words whitespace-pre-wrap empty:before:text-muted empty:before:content-[attr(data-placeholder)] ${className}`}
      />
    </div>
  )
}
