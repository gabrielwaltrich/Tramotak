import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ffmpegPath, probe, runFfmpeg } from '../../src/main/media/ffmpeg'
import { scanCourse } from '../../src/main/scanner/scan'
import { makeCourse } from '../helpers/fixture'

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => cleanup?.())

async function course(files: string[]) {
  const c = await makeCourse(files)
  cleanup = c.cleanup
  return c.root
}

const scan = (root: string) => scanCourse(root, { structure: 'flat', numbering: 'none' })

describe('aulas em áudio e MPEG-TS', () => {
  it('áudio sozinho vira aula (com legenda); com o nome de um vídeo, é anexo', async () => {
    const r = await scan(await course(['a.mp3', 'a.srt', 'b.mp4', 'b.mp3']))
    expect(r.lessons.map((l) => [l.relPath, l.kind, l.assets.map((x) => x.relPath)])).toEqual([
      ['a.mp3', 'video', ['a.srt']],
      ['b.mp4', 'video', ['b.mp3']]
    ])
  })

  it('.ts só vira vídeo quando é MPEG-TS; TypeScript continua documento', async () => {
    const root = await course(['codigo.ts', 'gravacao.ts'])
    await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mpegts', join(root, 'gravacao.ts')])
    await writeFile(join(root, 'codigo.ts'), 'export const x = 1\n'.repeat(100))
    const r = await scan(root)
    expect(r.lessons.map((l) => [l.relPath, l.kind])).toEqual([
      ['codigo.ts', 'document'],
      ['gravacao.ts', 'video']
    ])
  })

  // Sem scripts/fetch-ffmpeg.sh, o Linux usa o ffmpeg-static, que cai ao ler MPEG-TS; o erro precisa ser claro.
  it('MPEG-TS: pede conversão ou avisa que o FFmpeg não abre', async () => {
    const file = join(await course([]), 'v.ts')
    await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mpegts', file])
    if (process.platform === 'linux' && ffmpegPath().includes('ffmpeg-static')) await expect(probe(file)).rejects.toThrow('não conseguiu abrir')
    else expect((await probe(file)).compatibility).toMatchObject({ playable: false, plan: 'remux' })
  })

  it.each(['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac'])('%s toca no player', async (ext) => {
    const file = join(await course([]), `som.${ext}`)
    await runFfmpeg(['-f', 'lavfi', '-i', 'sine=duration=1', file])
    expect((await probe(file)).compatibility).toMatchObject({ playable: true })
  })
})
