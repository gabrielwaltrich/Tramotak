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

/** Pinta a seleção; pintar de novo troca a cor, e `null` tira. */
export function setColor(value: string, start: number, end: number, color: string | null): { value: string; start: number; end: number } {
  const open = /\{#[0-9a-fA-F]{6}\|$/.exec(value.slice(0, start))
  if (open && value[end] === '}') {
    start -= open[0].length
    end += 1
    value = value.slice(0, start) + value.slice(start + open[0].length, end - 1) + value.slice(end)
    end -= open[0].length + 1
  }
  while (start < end && /\s/.test(value[start])) start++
  while (end > start && /\s/.test(value[end - 1])) end--
  if (!color || start === end) return { value, start, end }
  // Cor não se aninha: as marcas que já estavam dentro saem.
  const text = value.slice(start, end).replace(/\{#[0-9a-fA-F]{6}\||\}/g, '')
  const mark = `{${color}|`
  return { value: `${value.slice(0, start)}${mark}${text}}${value.slice(end)}`, start: start + mark.length, end: start + mark.length + text.length }
}

/** Põe (ou tira) a marca em volta da seleção; sem seleção, deixa o cursor entre as marcas. */
export function toggleStyle(value: string, start: number, end: number, style: TextStyle): { value: string; start: number; end: number } {
  const mark = STYLE_MARK[style]
  const size = mark.length
  if (value.slice(start - size, start) === mark && value.slice(end, end + size) === mark) {
    return { value: value.slice(0, start - size) + value.slice(start, end) + value.slice(end + size), start: start - size, end: end - size }
  }
  // Espaços nas pontas ficam fora da marca.
  while (start < end && /\s/.test(value[start])) start++
  while (end > start && /\s/.test(value[end - 1])) end--
  return { value: value.slice(0, start) + mark + value.slice(start, end) + mark + value.slice(end), start: start + size, end: end + size }
}
