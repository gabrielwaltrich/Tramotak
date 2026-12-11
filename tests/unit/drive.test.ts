import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/db/database'
import { insertScannedCourse } from '../../src/main/db/courses'
import { lessonOriginalPath } from '../../src/main/db/lessons'
import { remoteFileOfAsset, remoteFileOfLesson, saveRemoteFiles } from '../../src/main/db/remote'
import { buildAuthUrl, GOOGLE_SCOPES, pkcePair } from '../../src/main/drive/auth'
import { setDriveCacheDir } from '../../src/main/drive/cache'
import { driveError, type DriveClient, type DriveFile } from '../../src/main/drive/client'
import { readDriveTree } from '../../src/main/drive/tree'
import { scanTree } from '../../src/main/scanner/scan'
import { DRIVE_ROOT_PREFIX, driveFolderId, isDriveRoot } from '@shared/drive'

const file = (id: string, name: string, size = 100): DriveFile => ({ id, name, mimeType: 'video/mp4', size, version: `v-${id}`, modifiedMs: 1000, isFolder: false })
const folder = (id: string, name: string): DriveFile => ({ ...file(id, name, 0), mimeType: 'application/vnd.google-apps.folder', isFolder: true })

/** Drive de mentira: pasta → filhos. */
function fakeClient(tree: Record<string, DriveFile[]>): DriveClient {
  return { children: async (id: string) => tree[id] ?? [] } as unknown as DriveClient
}

const COURSE = {
  root: [folder('m1', '1. Introdução'), folder('m2', '2. Avançado'), file('x', 'notas.tmp')],
  m1: [file('a', '1. Boas-vindas.mp4'), file('a-sub', '1. Boas-vindas.pt-BR.srt', 10), file('b', '2. Conceitos.mp4')],
  m2: [file('c', '1. Prática.mp4'), file('c-pdf', '1. Prática.pdf', 50)]
}

let db: Database
beforeEach(() => {
  db = openDatabase(':memory:')
  setDriveCacheDir(join('/tmp', 'tramotak-drive-test'))
})
afterEach(() => db.close())

describe('login com o Google', () => {
  it('PKCE: o desafio é o SHA-256 do verificador', () => {
    const { verifier, challenge } = pkcePair()
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
    expect(pkcePair().verifier).not.toBe(verifier)
  })

  it('a URL de autorização pede acesso offline e os dois escopos', () => {
    const url = new URL(buildAuthUrl({ clientId: 'id.apps.googleusercontent.com', redirectUri: 'http://127.0.0.1:5555', challenge: 'c', state: 's' }))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toBe(GOOGLE_SCOPES.join(' '))
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5555')
  })

  it('erros da API viram mensagens em português', async () => {
    const reply = (status: number, reason = '') => new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status })
    expect((await driveError(reply(404))).message).toMatch(/não encontrado/)
    expect((await driveError(reply(403, 'downloadQuotaExceeded'))).message).toMatch(/cota/)
    expect((await driveError(reply(401))).message).toMatch(/Conecte de novo/)
  })
})

describe('curso no Drive', () => {
  it('lê a árvore do Drive com o mesmo scanner do disco', async () => {
    const warnings: never[] = []
    const { tree, remote } = await readDriveTree(fakeClient({ ...COURSE, '1': COURSE.root, m1: COURSE.m1, m2: COURSE.m2 }), 'root', warnings)
    const scan = scanTree(tree, '', { structure: 'auto', numbering: 'dot' })
    expect(scan.structure).toBe('modules')
    expect(scan.modules.map((m) => m.title)).toEqual(['Introdução', 'Avançado'])
    expect(scan.stats).toMatchObject({ lessons: 3, videos: 3, subtitles: 1, attachments: 1 })
    expect(remote.get('1. Introdução/1. Boas-vindas.mp4')).toEqual({ fileId: 'a', size: 100, version: 'v-a' })
    expect(remote.has('notas.tmp')).toBe(false) // extensão ignorada
  })

  it('guarda os ids e acha o arquivo da aula e do anexo', async () => {
    const { tree, remote } = await readDriveTree(fakeClient({ root: COURSE.root, m1: COURSE.m1, m2: COURSE.m2 }), 'root', [])
    const scan = scanTree(tree, '', { structure: 'auto', numbering: 'dot' })
    const id = insertScannedCourse(db, { title: 'Drive', rootPath: `${DRIVE_ROOT_PREFIX}root`, numbering: 'dot', scanStructure: 'auto' }, scan)
    saveRemoteFiles(db, id, remote)

    const lesson = db.prepare("SELECT id FROM lessons WHERE rel_path = '1. Introdução/1. Boas-vindas.mp4'").get() as { id: number }
    expect(remoteFileOfLesson(db, lesson.id)).toMatchObject({ fileId: 'a', courseId: id })
    expect(lessonOriginalPath(db, lesson.id)).toMatch(/tramotak-drive-test[\\/]a-[0-9a-f]{8}\.mp4$/)

    const asset = db.prepare("SELECT id FROM lesson_assets WHERE rel_path LIKE '%.srt'").get() as { id: number }
    expect(remoteFileOfAsset(db, asset.id)).toMatchObject({ fileId: 'a-sub' })

    // O que sumiu do Drive sai da tabela ao salvar de novo.
    remote.delete('1. Introdução/2. Conceitos.mp4')
    saveRemoteFiles(db, id, remote)
    expect((db.prepare('SELECT COUNT(*) AS n FROM remote_files').get() as { n: number }).n).toBe(remote.size)
  })

  it('reconhece a raiz de um curso do Drive', () => {
    expect(isDriveRoot('gdrive:abc123')).toBe(true)
    expect(isDriveRoot('/home/eu/cursos')).toBe(false)
    expect(driveFolderId('gdrive:abc123')).toBe('abc123')
  })
})

describe('backup no Drive', () => {
  it('envia o backup, guarda o estado e mantém só os 7 automáticos mais novos', async () => {
    const { DriveBackup } = await import('../../src/main/drive/backup')
    const uploaded: string[] = []
    const removed: string[] = []
    const existing = Array.from({ length: 8 }, (_, i) => ({ id: `old${i}`, name: `Tramotak-auto-2020-01-0${i + 1}-0900.db`, bytes: 1, modifiedAt: i }))
    existing.push({ id: 'novo', name: 'Tramotak-auto-2024-05-03-1030.db', bytes: 10, modifiedAt: 99 })
    const client = {
      ensureFolder: async () => 'pasta',
      uploadFile: async (name: string, parent: string, path: string) => {
        expect(parent).toBe('pasta')
        expect(statSync(path).size).toBeGreaterThan(0)
        uploaded.push(name)
        return 'novo'
      },
      backups: async () => existing,
      trash: async (id: string) => void removed.push(id)
    } as unknown as DriveClient
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const backup = new DriveBackup({ db, client, tmpDir: mkdtempSync(join(tmpdir(), 'drive-bk-')), connected: () => true, now: () => new Date(2024, 4, 3, 10, 30) })

    expect(backup.due()).toBe(false) // desligado
    backup.setEnabled(true)
    expect(backup.due()).toBe(true)

    const status = await backup.run()
    expect(status).toMatchObject({ enabled: true, error: null, lastFile: 'Tramotak-auto-2024-05-03-1030.db' })
    expect(uploaded).toEqual(['Tramotak-auto-2024-05-03-1030.db'])
    expect(removed.sort()).toEqual(['old0', 'old1']) // 9 no Drive (com o novo): ficam os 7 mais novos por data
    expect(backup.due()).toBe(false)
  })

  it('uma falha fica registrada e a próxima tentativa é feita logo', async () => {
    const { DriveBackup } = await import('../../src/main/drive/backup')
    const client = {
      ensureFolder: async () => {
        throw new Error('sem rede')
      }
    } as unknown as DriveClient
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const backup = new DriveBackup({ db, client, tmpDir: mkdtempSync(join(tmpdir(), 'drive-bk-')), connected: () => true })
    backup.setEnabled(true)
    const status = await backup.run()
    expect(status.error).toBe('sem rede')
    expect(status.failingSince).not.toBeNull()
    expect(backup.due()).toBe(true)
  })
})
