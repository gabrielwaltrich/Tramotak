import { describe, expect, it } from 'vitest'
import { isMpegTs } from '../../src/main/scanner/files'

describe('.ts: vídeo ou código', () => {
  const binary = (length: number, sync: number[]) => {
    const head = new Uint8Array(length)
    for (const i of sync) head[i] = 0x47
    return head
  }
  it('reconhece o vídeo, mesmo com pacotes de 192 bytes ou algo antes do primeiro pacote', () => {
    expect(isMpegTs(binary(4096, [0, 188, 376]))).toBe(true)
    expect(isMpegTs(binary(4096, [4, 196, 388]))).toBe(true)
    expect(isMpegTs(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0x47]))).toBe(true)
  })
  it('deixa o código TypeScript como material', () => {
    expect(isMpegTs(new TextEncoder().encode("// Ação\nexport const x = 'G'\n".repeat(40)))).toBe(false)
    expect(isMpegTs(new Uint8Array([0xff, 0xfe, 0x65, 0, 0x78, 0]))).toBe(false)
    expect(isMpegTs(new Uint8Array())).toBe(false)
  })
})
