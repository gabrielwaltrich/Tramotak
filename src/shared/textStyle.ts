/** Marcas simples das anotações: **negrito**, *itálico*, __sublinhado__ e {#e11d48|cor}. */
export type TextStyle = 'bold' | 'italic' | 'underline'
export const STYLE_MARK: Record<TextStyle, string> = { bold: '**', italic: '*', underline: '__' }

export interface StyledPart {
  value: string
  styles: TextStyle[]
  /** Cor da letra (`#rrggbb`). */
  color?: string
}

// Só vale marca colada no texto e fora de palavras: "2 * 3 * 4" e "meu__arquivo__x" ficam como estão.
const MARKED = /\*\*(?=\S)([^\n]+?)(?<=\S)\*\*(?!\*)|(?<!\w)__(?=\S)([^\n]+?)(?<=\S)__(?!\w)|(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\w*])/
const COLORED = /\{(#[0-9a-fA-F]{6})\|([^{}\n]+)\}/

export function splitStyles(text: string, styles: TextStyle[] = [], color?: string): StyledPart[] {
  const colored = COLORED.exec(text)
  const marked = MARKED.exec(text)
  // Vale a marca que começa antes: assim cor dentro de negrito (e o contrário) funciona.
  const m = colored && (!marked || colored.index <= marked.index) ? colored : marked
  if (!m) return text ? [{ value: text, styles, ...(color && { color }) }] : []
  let inner: string
  let added = styles
  let tint = color
  if (m === colored) [tint, inner] = [m[1], m[2]]
  else {
    const style: TextStyle = m[1] !== undefined ? 'bold' : m[2] !== undefined ? 'underline' : 'italic'
    inner = m[1] ?? m[2] ?? m[3]
    added = [...styles, style]
  }
  return [
    ...splitStyles(text.slice(0, m.index), styles, color),
    ...splitStyles(inner, added, tint),
    ...splitStyles(text.slice(m.index + m[0].length), styles, color)
  ]
}

/** O texto sem as marcas, para onde a formatação não aparece (frente de um flashcard). */
export const plainText = (text: string): string =>
  splitStyles(text)
    .map((p) => p.value)
    .join('')

const MARK_ORDER: TextStyle[] = ['bold', 'underline', 'italic']

/** O caminho de volta de `splitStyles`: trechos já formatados viram o texto com as marcas. */
export function joinStyles(parts: StyledPart[]): string {
  // Marca não atravessa linha.
  return splitLines(parts).map((line) => wrap(line, 0)).join('\n')
}

function splitLines(parts: StyledPart[]): StyledPart[][] {
  const lines: StyledPart[][] = [[]]
  for (const part of parts) {
    part.value.split('\n').forEach((value, i) => {
      if (i) lines.push([])
      if (value) lines[lines.length - 1].push({ ...part, value })
    })
  }
  return lines
}

/** Agrupa os vizinhos que têm a mesma marca (nível 0 é a cor), para não sair `**a****b**`. */
function wrap(parts: StyledPart[], level: number): string {
  if (level > MARK_ORDER.length) return parts.map((p) => p.value).join('')
  const style = MARK_ORDER[level - 1]
  const key = (p: StyledPart) => (level === 0 ? (p.color ?? '') : p.styles.includes(style) ? style : '')
  let out = ''
  for (let i = 0; i < parts.length; ) {
    let j = i + 1
    while (j < parts.length && key(parts[j]) === key(parts[i])) j++
    const inner = wrap(parts.slice(i, j), level + 1)
    const mark = key(parts[i])
    // Espaços nas pontas ficam fora da marca, senão ela não vale.
    const [, before, text, after] = /^(\s*)(.*?)(\s*)$/s.exec(inner)!
    if (!mark || !text) out += inner
    else if (level === 0) out += `${before}{${mark}|${text.replace(/[{}]/g, '')}}${after}`
    else out += `${before}${STYLE_MARK[style]}${text}${STYLE_MARK[style]}${after}`
    i = j
  }
  return out
}
