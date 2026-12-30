import { afterEach, describe, expect, it } from 'vitest'
import { scanCourse } from '../../src/main/scanner/scan'
import { cleanTitle } from '../../src/main/scanner/titles'
import { makeCourse } from '../helpers/fixture'

describe('curso dentro de uma pasta que só o embrulha', () => {
  let cleanup: (() => Promise<void>) | null = null
  afterEach(async () => cleanup?.())

  const course = [
    'Curso/Level 1/1.1 Day of the Dead/audio.mp3',
    'Curso/Level 1/1.1 Day of the Dead/texto.pdf',
    'Curso/Level 1/1.2 A Kiss/audio.mp3',
    'Curso/Level 2/2.1 Outra/audio.mp3'
  ]

  for (const structure of ['auto', 'submodules'] as const) {
    it(`separa os levels e as pastas de dentro (${structure})`, async () => {
      const fixture = await makeCourse(course)
      cleanup = fixture.cleanup
      const scan = await scanCourse(fixture.root, { structure, numbering: 'dot' })
      expect(scan.modules.map((m) => [m.title, m.children.map((c) => c.title)])).toEqual([
        ['Level 1', ['1.1 Day of the Dead', '1.2 A Kiss']],
        ['Level 2', ['2.1 Outra']]
      ])
      // Os caminhos continuam os mesmos: progresso e anotações não se perdem.
      expect(scan.modules[1].children[0].lessons[0].relPath).toBe('Curso/Level 2/2.1 Outra/audio.mp3')
      expect(scan.warnings.map((w) => w.code)).toContain('wrapper')
    })
  }

  it('mantém cada pasta de aula separada mesmo com arquivos e pastas ao lado do curso', async () => {
    const fixture = await makeCourse([...course, 'guia.pdf', 'Extras/e.pdf'])
    cleanup = fixture.cleanup
    const scan = await scanCourse(fixture.root, { structure: 'submodules', numbering: 'dot' })
    expect(scan.modules.map((m) => [m.title, m.children.map((c) => c.title)])).toEqual([
      ['Curso', ['Level 1', 'Level 2']],
      ['Extras', []]
    ])
    expect(scan.modules[0].children[0].children.map((c) => c.title)).toEqual(['1.1 Day of the Dead', '1.2 A Kiss'])
    expect(scan.lessons.map((l) => l.relPath)).toEqual(['guia.pdf'])
  })

  it('não pula a pasta quando tudo cabe em módulo e submódulo', async () => {
    const fixture = await makeCourse(['Parte 1/Tema/a.mp4'])
    cleanup = fixture.cleanup
    const scan = await scanCourse(fixture.root, { structure: 'auto', numbering: 'dot' })
    expect(scan.modules.map((m) => m.title)).toEqual(['Parte 1'])
  })

  it('repete as pastas em qualquer profundidade', async () => {
    const fixture = await makeCourse([
      'English/English/Level 1/1.1 Day/a.mp3',
      'English/English/Level 1/1.1 Day/a.pdf',
      'Pronunciation/Accent Course/Lesson 1/a.mp3',
      'Pronunciation/Accent Course/Lesson 2/a.mp3'
    ])
    cleanup = fixture.cleanup
    for (const structure of ['auto', 'submodules'] as const) {
      const scan = await scanCourse(fixture.root, { structure, numbering: 'none' })
      const tree = (mods: typeof scan.modules): unknown[] => mods.map((m) => (m.children.length ? [m.title, tree(m.children)] : m.title))
      expect(tree(scan.modules)).toEqual([
        ['English', [['English', [['Level 1', ['1.1 Day']]]]]],
        ['Pronunciation', [['Accent Course', ['Lesson 1', 'Lesson 2']]]]
      ])
    }
  })

  it('só tira numeração que é prefixo, não o "1.2" do nome', () => {
    expect(cleanTitle('1.2 A Kiss', 'dot', false)).toBe('1.2 A Kiss')
    expect(cleanTitle('1.2. A Kiss', 'dot', false)).toBe('A Kiss')
    expect(cleanTitle('01.Intro', 'dot', false)).toBe('Intro')
  })
})
