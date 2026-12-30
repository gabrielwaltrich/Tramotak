import { describe, expect, it } from 'vitest'
import { alignSentences, bareWord, checkDictation, slicePhrase, parseJsonObject, sentenceAround, parseLrc, splitVerses, currentLine, segmentsToLines, splitSentences } from '../../src/shared/readAlong'

const spoken = [
  { start: 0, end: 2, text: 'the day of the dead' },
  { start: 2, end: 8, text: 'I arrive in Guatemala on the day of the dead November 1st.' },
  { start: 8, end: 12, text: "I'm curious about this holliday." }
]

describe('trecho para treinar', () => {
  const line = { text: 'one two three four five', start: 10, end: 20 }

  it('recorta as palavras e estima o horário dentro da frase', () => {
    const part = slicePhrase(line, { from: 2, to: 3 })
    expect(part.text).toBe('three four')
    expect(part.start).toBeGreaterThan(12)
    expect(part.end).toBeLessThan(19)
    expect(part.end).toBeGreaterThan(part.start)
    expect(slicePhrase(line, null)).toBe(line)
    expect(slicePhrase(line, { from: 0, to: 4 })).toBe(line)
  })
})

describe('ler junto', () => {
  it('divide o texto em frases, juntando linhas quebradas e sem cortar em abreviações', () => {
    expect(splitSentences('Mr. Smith lives in San\nFrancisco. He went shopping!\n\nVocabulary')).toEqual([
      'Mr. Smith lives in San Francisco.',
      'He went shopping!',
      'Vocabulary'
    ])
  })

  it('dá ao texto original os horários da fala, mesmo com erros do reconhecimento', () => {
    const lines = alignSentences(
      splitSentences("Day of the Dead. I arrive in Guatemala on the Day of the Dead, November 1st. I'm curious about this holiday.\n\nCopyright notice for the whole package."),
      spoken
    )!
    expect(lines.map((l) => l.text)[2]).toBe("I'm curious about this holiday.")
    expect(lines[0].start).toBeLessThan(2)
    expect(lines[1].start).toBeGreaterThanOrEqual(2)
    expect(lines[2].start).toBeGreaterThanOrEqual(8)
    expect(lines[3]).toMatchObject({ start: null, end: null })
  })

  it('num PDF com várias lições, mostra só o trecho que o áudio lê', () => {
    const other = (n: number) => Array.from({ length: 300 }, (_, i) => `Lesson ${n} sentence ${i} talks about something else entirely.`)
    const lesson = ['Day of the Dead.', 'I arrive in Guatemala on the Day of the Dead, November 1st.', "I'm curious about this holiday."]
    const lines = alignSentences([...other(1), ...lesson, ...other(2)], spoken)!
    expect(lines.map((l) => l.text).filter((t) => lesson.includes(t))).toEqual(lesson)
    expect(lines.length).toBeLessThan(6)
  })

  it('recusa um texto que não é o do áudio', () => {
    expect(alignSentences(['Kubernetes schedules pods on the nodes of a cluster.', 'Each deployment keeps replicas running.'], spoken)).toBeNull()
  })

  it('sem texto do curso, junta os pedaços da fala até o fim da frase', () => {
    expect(
      segmentsToLines([
        { start: 0, end: 1, text: 'There are people' },
        { start: 1, end: 2, text: 'everywhere.' },
        { start: 2, end: 3, text: 'Families' }
      ])
    ).toEqual([
      { text: 'There are people everywhere.', start: 0, end: 2 },
      { text: 'Families', start: 2, end: 3 }
    ])
  })

  it('acha a frase atual', () => {
    const lines = [
      { text: 'a', start: 0, end: 2 },
      { text: 'título', start: null, end: null },
      { text: 'b', start: 3, end: 4 }
    ]
    expect([currentLine(lines, 1), currentLine(lines, 2.5), currentLine(lines, 3)]).toEqual([0, 0, 2])
  })

  it('limpa a palavra minerada e lê o JSON da IA mesmo cercado de texto', () => {
    expect([bareWord('“holiday.”'), bareWord("I'm,"), bareWord('—')]).toEqual(['holiday', "I'm", ''])
    expect(parseJsonObject('```json\n{"1": "Oi"}\n```')).toEqual({ 1: 'Oi' })
    expect(() => parseJsonObject('não sei')).toThrow()
  })

  it('acha a frase em volta da palavra selecionada', () => {
    const text = 'The dog runs. He runs to the bank of the river. Then he sleeps.'
    expect(sentenceAround(text, text.indexOf('bank'))).toBe('He runs to the bank of the river.')
    expect(sentenceAround(text, text.indexOf('sleeps'))).toBe('Then he sleeps.')
  })

  it('lê a letra sincronizada e separa versos sem pontuação', () => {
    const lrc = '[ar:Alguém]\n[00:01.50]first verse here\n[00:04.00]\n[00:10.00][00:20.00]<00:10.10>the chorus\n'
    expect(parseLrc(lrc)).toEqual([
      { text: 'first verse here', start: 1.5, end: 4 },
      { text: 'the chorus', start: 10, end: 20 },
      { text: 'the chorus', start: 20, end: 25 }
    ])
    expect(splitVerses('[Verso 1]\nwalking down the road\nnothing in my hand\nlooking for the sun\nacross the land')).toHaveLength(4)
    expect(splitVerses('One sentence here.\nAnother one here.\nA third one.\nAnd a fourth.')).toBeNull()
  })

  it('sem pontuação (música), cada trecho vira um verso', () => {
    const verses = [1, 2, 3, 4].map((n) => ({ start: n, end: n + 1, text: `verse ${n}` }))
    expect(segmentsToLines(verses).map((l) => l.text)).toEqual(['verse 1', 'verse 2', 'verse 3', 'verse 4'])
  })

  it('confere o ditado palavra por palavra', () => {
    const result = checkDictation("I'm curious about this holiday.", 'im curious this holidays')
    expect(result.words.map((w) => w.ok)).toEqual([true, true, false, true, false])
    expect(result.percent).toBe(60)
  })
})

describe('ditado', () => {
  it('não diferencia maiúsculas de minúsculas', () => {
    expect(checkDictation('Our community.', 'OUR COMMUNITY').percent).toBe(100)
    expect(checkDictation('our community', 'Our Community').percent).toBe(100)
  })

  it('uma palavra escrita revela todas as repetições dela', () => {
    const chorus = "She's a monster, beautiful monster, beautiful monster"
    const result = checkDictation(chorus, 'monster')
    expect(result.words.filter((w) => w.ok)).toHaveLength(3)
    expect(checkDictation(chorus, 'beautiful monster').words.filter((w) => !w.ok).map((w) => w.text)).toEqual(["She's", 'a'])
  })
})
