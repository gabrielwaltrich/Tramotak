import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Numbering, ScannedLesson, ScannedModule, Structure } from '@shared/course'
import { classify } from '../../src/main/scanner/files'
import { naturalCompare } from '../../src/main/scanner/naturalSort'
import { scanTree, type DirNode } from '../../src/main/scanner/scan'

/**
 * Vetores do scanner compartilhados com o app Android (tests/scan-vectors): o celular precisa montar as mesmas aulas
 * (mesmos caminhos relativos, que identificam o progresso e as anotações na sincronização). `UPDATE_VECTORS=1` regrava `out`.
 */
interface TreeJson {
  f?: string[]
  d?: Record<string, TreeJson>
}
interface Case {
  name: string
  options: { structure: Structure; numbering: Numbering }
  in: TreeJson
  out?: unknown
}

const FILE = join(__dirname, '..', 'scan-vectors', 'courses.json')

function toNode(json: TreeJson, name: string, rel: string): DirNode {
  const join2 = (parent: string, n: string) => (parent ? `${parent}/${n}` : n)
  const files = (json.f ?? []).map((n) => ({ name: n, rel: join2(rel, n), cls: classify(n), size: 0, mtimeMs: 0 })).filter((f) => f.cls !== 'ignored')
  const dirs = Object.entries(json.d ?? {}).map(([n, child]) => toNode(child, n, join2(rel, n)))
  dirs.sort((a, b) => naturalCompare(a.name, b.name))
  files.sort((a, b) => naturalCompare(a.name, b.name))
  return { name, rel, dirs, files }
}

const lessonOut = (l: ScannedLesson) => ({ rel: l.relPath, title: l.title, kind: l.kind, assets: l.assets.map((a) => ({ kind: a.kind, rel: a.relPath, lang: a.lang })) })
const moduleOut = (m: ScannedModule): unknown => ({ title: m.title, rel: m.relPath, lessons: m.lessons.map(lessonOut), children: m.children.map(moduleOut) })

function run(c: Case) {
  const scan = scanTree(toNode(c.in, '', ''), '', c.options)
  return { structure: scan.structure, lessons: scan.lessons.map(lessonOut), modules: scan.modules.map(moduleOut) }
}

const vector = JSON.parse(readFileSync(FILE, 'utf8')) as { description: string; cases: Case[] }

if (process.env.UPDATE_VECTORS) {
  for (const c of vector.cases) c.out = run(c)
  writeFileSync(FILE, JSON.stringify(vector, null, 2) + '\n')
}

describe('vetores do scanner', () => {
  it.each(vector.cases)('$name', (c) => {
    expect(run(c)).toEqual(c.out)
  })
})
