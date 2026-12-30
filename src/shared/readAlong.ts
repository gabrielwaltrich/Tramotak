/**
 * "Ler junto": o texto em frases, cada uma com o horário em que é falada. Quando o curso traz o texto (PDF, TXT), ele
 * é casado com a fala reconhecida (transcrição ou legenda), que só entra para dar os horários: o que aparece na tela
 * é o texto original, sem os erros do reconhecimento. Lógica pura, usada pelos dois lados.
 */

export interface TimedSegment {
  start: number
  end: number
  text: string
}

export interface ReadAlongLine {
  text: string
  /** `null` = frase do texto que não é falada neste áudio (título, outra parte do material). */
  start: number | null
  end: number | null
}

/** Frações mínimas para dizer que um texto é o deste áudio: das palavras faladas e, das do texto, o bastante. */
const MIN_SPOKEN_MATCH = 0.5
const MIN_TEXT_MATCH = 0.1
/** Teto da matriz do alinhamento (~64 MB); uma hora de fala contra o texto dela cabe com folga. */
const MAX_CELLS = 64_000_000

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .match(/[\p{L}\p{N}]+/gu) ?? []

/** Abreviações comuns que terminam em ponto sem encerrar a frase. */
const ABBREVIATION = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Sr|Sra|Prof|St|vs|etc|[A-Z])\.$/

/** Texto corrido em frases. Linha em branco separa parágrafos; a quebra simples (comum em PDF) vira espaço. */
export function splitSentences(text: string): string[] {
  const out: string[] = []
  for (const paragraph of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    let pending = ''
    for (const piece of paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…]["”')\]]?)\s+/)) {
      pending = pending ? `${pending} ${piece}` : piece
      if (ABBREVIATION.test(pending)) continue
      if (words(pending).length) out.push(pending)
      pending = ''
    }
    if (words(pending).length) out.push(pending)
  }
  return out
}

/** Pares (i, j) de palavras iguais na maior subsequência comum, em ordem. */
function commonWords(a: string[], b: string[]): [number, number][] {
  const n = a.length
  const m = b.length
  if (!n || !m || (n + 1) * (m + 1) > MAX_CELLS) return []
  const width = m + 1
  const table = new Uint16Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  const pairs: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) pairs.push([i++, j++])
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++
    else j++
  }
  return pairs
}

/** Cada palavra falada com um horário estimado: o segmento dividido pelo tamanho das palavras. */
function timedWords(segments: TimedSegment[]): { word: string; start: number; end: number }[] {
  return segments.flatMap((s) => {
    const list = words(s.text)
    const total = list.reduce((sum, w) => sum + w.length, 0)
    let done = 0
    return list.map((word) => {
      const start = s.start + ((s.end - s.start) * done) / total
      done += word.length
      return { word, start, end: s.start + ((s.end - s.start) * done) / total }
    })
  })
}

/**
 * Num texto bem maior que a fala (o PDF do curso inteiro), as frases do trecho que este áudio lê. Procura a janela com
 * mais sequências de três palavras também faladas: palavras soltas se repetem em qualquer lição, sequências não.
 */
function spokenExcerpt(sentences: string[], spoken: string[]): string[] {
  const perLine = sentences.map(words)
  const written = perLine.flat()
  const size = Math.ceil(spoken.length * 1.5) + 50
  if (written.length <= size * 2) return sentences

  const trigram = (list: string[], i: number) => `${list[i]} ${list[i + 1]} ${list[i + 2]}`
  const said = new Set(spoken.slice(0, -2).map((_, i) => trigram(spoken, i)))
  const hit = written.map((_, i) => (i + 2 < written.length && said.has(trigram(written, i)) ? 1 : 0))
  let sum = 0
  let best = 0
  let end = 0
  for (let i = 0; i < written.length; i++) {
    sum += hit[i] - (i >= size ? hit[i - size] : 0)
    if (sum > best) {
      best = sum
      end = i
    }
  }
  if (!best) return []
  // Da primeira à última sequência falada dentro da janela, só com frases inteiras.
  let from = Math.max(0, end - size + 1)
  while (!hit[from]) from++
  let to = end
  while (!hit[to]) to--
  let done = 0
  return sentences.filter((_, line) => {
    const start = done
    done += perLine[line].length
    return done > from && start <= to + 2
  })
}

/** Dá horário às frases do texto; `null` se o texto não é o que se fala no áudio. */
export function alignSentences(sentences: string[], segments: TimedSegment[]): ReadAlongLine[] | null {
  const spoken = timedWords(segments)
  sentences = spokenExcerpt(
    sentences,
    spoken.map((w) => w.word)
  )
  const written: { word: string; line: number }[] = sentences.flatMap((s, line) => words(s).map((word) => ({ word, line })))
  const pairs = commonWords(
    written.map((w) => w.word),
    spoken.map((w) => w.word)
  )

  // Uma palavra solta ("the", "a") casa com qualquer coisa: a frase precisa de parte razoável das palavras dela.
  const hits = sentences.map(() => [] as number[])
  for (const [i, j] of pairs) hits[written[i].line].push(j)
  const lines: ReadAlongLine[] = sentences.map((text, line) => {
    const found = hits[line]
    const needed = Math.ceil(words(text).length * 0.4)
    if (!found.length || found.length < needed) return { text, start: null, end: null }
    return { text, start: spoken[found[0]].start, end: spoken[found[found.length - 1]].end }
  })

  const matched = lines.reduce((sum, l, i) => (l.start === null ? sum : sum + hits[i].length), 0)
  if (!spoken.length || matched / spoken.length < MIN_SPOKEN_MATCH || matched / written.length < MIN_TEXT_MATCH) return null

  // Frases sem casamento entre duas casadas (o reconhecimento errou tudo): repartem o intervalo entre elas.
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].start !== null) continue
    let j = i
    while (j < lines.length && lines[j].start === null) j++
    const from = i > 0 ? lines[i - 1].end : null
    const to = j < lines.length ? lines[j].start : null
    if (from !== null && to !== null && to - from > 0.5) {
      const step = (to - from) / (j - i)
      for (let k = i; k < j; k++) lines[k] = { text: lines[k].text, start: from + step * (k - i), end: from + step * (k - i + 1) }
    }
    i = j
  }
  return lines
}

/** Sem texto do curso: as próprias falas, juntando os pedaços até o fim de cada frase. */
export function segmentsToLines(segments: TimedSegment[]): ReadAlongLine[] {
  // Fala quase sem pontuação (música cantada): juntar daria blocos enormes, então cada trecho é um verso.
  const ended = segments.filter((s) => /[.!?…]["”')\]]?$/.test(s.text.trim())).length
  if (ended < segments.length / 4) {
    return segments.map((s) => ({ text: s.text.trim(), start: s.start, end: s.end })).filter((l) => l.text)
  }
  const out: ReadAlongLine[] = []
  let current: { text: string; start: number; end: number } | null = null
  for (const s of segments) {
    const text = s.text.trim()
    if (!text) continue
    current = current ? { text: `${current.text} ${text}`, start: current.start, end: s.end } : { text, start: s.start, end: s.end }
    if (/[.!?…]["”')\]]?$/.test(current.text) || current.text.length > 200) {
      out.push(current)
      current = null
    }
  }
  if (current) out.push(current)
  return out
}

/** Frase que está sendo falada: a última que já começou (os vãos de silêncio continuam na anterior). */
export function currentLine(lines: ReadAlongLine[], time: number): number {
  let found = -1
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i].start
    if (start !== null && start <= time + 0.05) found = i
  }
  return found
}

/** Intervalo de palavras de uma frase (contando do 0, as duas pontas incluídas). */
export interface WordRange {
  from: number
  to: number
}

/**
 * Trecho de uma frase para treinar. As legendas só dão o horário da frase inteira, então o do trecho é estimado pela
 * posição das letras, com uma folga nas pontas para não cortar palavra.
 */
export function slicePhrase<T extends { text: string; start: number; end: number }>(line: T, range: WordRange | null): T {
  const all = line.text.split(/\s+/).filter(Boolean)
  if (!range || !all.length) return line
  const from = Math.max(0, Math.min(range.from, range.to, all.length - 1))
  const to = Math.min(all.length - 1, Math.max(range.from, range.to))
  if (from === 0 && to === all.length - 1) return line
  const total = all.join(' ').length
  const before = from === 0 ? 0 : all.slice(0, from).join(' ').length + 1
  const upTo = all.slice(0, to + 1).join(' ').length
  const at = (chars: number) => line.start + ((line.end - line.start) * chars) / total
  return { ...line, text: all.slice(from, to + 1).join(' '), start: Math.max(line.start, at(before) - 0.35), end: Math.min(line.end, at(upTo) + 0.35) }
}

/**
 * Ditado: quais palavras da frase a pessoa descobriu (ignora maiúsculas, acentos e pontuação). Escrever uma vez vale
 * para todas as repetições: num refrão, "monster" revela cada "monster" do trecho.
 */
export function checkDictation(expected: string, typed: string): { words: { text: string; ok: boolean }[]; percent: number } {
  const shown = expected.split(/\s+/).filter((w) => words(w).length)
  const parts = shown.flatMap((w, index) => words(w).map((word) => ({ word, index })))
  const heard = new Set(words(typed))
  const ok = new Set(parts.flatMap((p, i) => (heard.has(p.word) ? [i] : [])))
  const result = shown.map((text, index) => ({ text, ok: parts.every((p, i) => p.index !== index || ok.has(i)) }))
  return { words: result, percent: parts.length ? Math.round((ok.size / parts.length) * 100) : 0 }
}

/** Frases por pedido de tradução: cabe na resposta de qualquer modelo. */
export const TRANSLATE_BATCH = 40

const vttTime = (sec: number) => new Date(Math.max(0, Math.round(sec * 1000))).toISOString().slice(11, 23)

/** Legenda WebVTT com a tradução (e, se pedido, o original acima) de cada frase que já tem horário; `null` se nenhuma tiver. */
export function translationVtt(lines: { start: number | null; end: number | null; text?: string }[], translations: (string | null)[], withOriginal = false): string | null {
  const cues = lines.flatMap((line, i) => {
    const text = translations[i]?.replace(/\s+/g, ' ').trim()
    if (!text || line.start === null || line.end === null) return []
    const safe = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    const original = withOriginal && line.text ? `${safe(line.text.replace(/\s+/g, ' '))}\n` : ''
    return [`${vttTime(line.start)} --> ${vttTime(line.end)}\n${original}${safe(text)}`]
  })
  return cues.length ? `WEBVTT\n\n${cues.join('\n\n')}\n` : null
}

/** Frases vizinhas enviadas junto, para a tradução ler como um texto e não como frases soltas. */
export const TRANSLATE_CONTEXT = 6
/** Teto do glossário: os termos mais antigos (os primeiros da aula, em geral os centrais) ficam. */
export const GLOSSARY_LIMIT = 80

export interface TranslationContext {
  /** Frases anteriores, já traduzidas. */
  before?: { original: string; translation: string }[]
  /** Próximas frases, só para entender a que continua. */
  after?: string[]
  /** Termos já escolhidos nesta aula: original → português. */
  glossary?: Record<string, string>
}

export function translationPrompt(lines: string[], context: TranslationContext = {}): { system: string; user: string } {
  return {
    system: [
      'Você traduz falas de aulas para o português do Brasil, para um estudante que quer entender exatamente o que o professor diz e aprender o idioma original.',
      '- Fidelidade: não resuma, não omita, não acrescente nem explique. Mantenha o grau de certeza, a ênfase e o registro.',
      '- Pontuação: o original costuma vir de transcrição automática (sobretudo em música), sem pontuação ou com ela no lugar errado. Pontue o português corretamente, pelo sentido, sem copiar esses erros.',
      '- Fluidez: português natural, não palavra por palavra. Expressões idiomáticas viram o equivalente em português. As frases são trechos seguidos da mesma fala e uma pode terminar na seguinte: leia o conjunto, mas traduza cada número só com o que está nele.',
      '- Termos técnicos: use o termo consagrado na área no Brasil; na primeira vez que aparecer, ponha o original entre parênteses. O que se usa em inglês no Brasil fica em inglês. Siga sempre o "glossario" recebido.',
      '- Estrutura acadêmica: preserve numeração, marcadores, títulos, citações (autor, ano), referências a figuras e tabelas, fórmulas, código, unidades, siglas e nomes próprios.',
      '- A fala pode ter sido transcrita por máquina: se uma palavra estiver claramente errada, traduza o sentido pretendido, sem inventar conteúdo.',
      'Recebe um JSON com "frases" ({"número": "frase"}), "glossario" e, só como contexto (não traduza de novo), "antes" e "depois". Devolve só um JSON {"frases": {os mesmos números: tradução}, "glossario": {termo técnico original novo: tradução usada}}.'
    ].join('\n'),
    user: JSON.stringify({
      antes: (context.before ?? []).map((c) => [c.original, c.translation]),
      glossario: context.glossary ?? {},
      frases: Object.fromEntries(lines.map((text, i) => [i + 1, text])),
      depois: context.after ?? []
    })
  }
}

export function meaningPrompt(word: string, sentence: string): { system: string; user: string } {
  return {
    system:
      'Você ajuda um estudante brasileiro a aprender vocabulário. Recebe uma palavra e a frase em que ela apareceu. Devolva só um JSON {"meaning": "..."} com a tradução da palavra para o português do Brasil, no sentido que ela tem NESSA frase, curta (no máximo 12 palavras). Se ela fizer parte de uma expressão na frase, diga a expressão e o sentido dela.',
    user: JSON.stringify({ word, sentence })
  }
}

/** Objeto JSON dentro da resposta da IA (que às vezes vem cercado de texto ou de ```). */
export function parseJsonObject(answer: string): Record<string, unknown> {
  const from = answer.indexOf('{')
  const to = answer.lastIndexOf('}')
  try {
    const data: unknown = JSON.parse(answer.slice(from, to + 1))
    if (from >= 0 && data && typeof data === 'object') return data as Record<string, unknown>
  } catch {
    // cai no erro abaixo
  }
  throw new Error('A IA não respondeu no formato esperado. Tente de novo.')
}

/** A palavra clicada, sem a pontuação em volta. */
export const bareWord = (token: string): string => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** A frase em volta de uma posição do texto: o contexto de uma palavra selecionada. */
export function sentenceAround(text: string, offset: number): string {
  let from = 0
  for (const end of text.matchAll(/[.!?…]["”')\]]?\s+/g)) {
    const next = end.index + end[0].length
    if (next > offset) return text.slice(from, next).trim()
    from = next
  }
  return text.slice(from).trim()
}

/** Letra de música ou poema: um verso por linha, quase sem pontuação no fim. */
export function splitVerses(text: string): string[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\[[^\]]*\]$/.test(l)) // "[Refrão]", "[Verse 1]"
  if (lines.length < 4) return null
  const median = lines.map((l) => l.length).sort((a, b) => a - b)[Math.floor(lines.length / 2)]
  const punctuated = lines.filter((l) => /[.!?…]["”')\]]?$/.test(l)).length
  return median < 60 && punctuated < lines.length / 2 ? lines : null
}

/** Letra sincronizada (.lrc): cada verso com o horário em que começa; vai até o próximo. */
export function parseLrc(text: string): ReadAlongLine[] {
  const offset = Number(/^\[offset:\s*([+-]?\d+)\]/im.exec(text)?.[1] ?? 0) / 1000
  const stamps: { start: number; text: string }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const head = /^(?:\s*\[\d+:\d+(?:[.:]\d+)?\])+/.exec(raw)?.[0]
    if (!head) continue
    // Marcas por palavra (<00:12.30>) do LRC estendido saem do texto.
    const verse = raw.slice(head.length).replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim()
    for (const m of head.matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) {
      const start = Number(m[1]) * 60 + Number(m[2]) + Number(`0.${m[3] ?? 0}`) - offset
      stamps.push({ start: Math.max(0, start), text: verse })
    }
  }
  stamps.sort((a, b) => a.start - b.start)
  // Linha vazia marca o fim do verso anterior (trecho só instrumental).
  return stamps.flatMap((s, i) => (s.text ? [{ text: s.text, start: s.start, end: stamps[i + 1]?.start ?? s.start + 5 }] : []))
}
