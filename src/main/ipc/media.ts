import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import type { Compatibility, MediaJobKind, WhisperModelId } from '@shared/media'
import { downloadModel, installedModels, modelInfo, modelPath, transcribeLocal, whisperBinary } from '../media/whisperLocal'
import { IPC } from '@shared/ipc'
import type { Database } from '../db/database'
import { getSettings } from '../db/settings'
import { lessonFilePath } from '../db/lessons'
import { remoteFileOfLesson } from '../db/remote'
import { courseVideoLessons, deleteTranscript, getConversion, getTranscript, setConversion } from '../db/media'
import { ffmpegPath, probe } from '../media/ffmpeg'
import { conversionStorage, MediaQueue } from '../media/jobs'
import { getSecret, hasSecret, setSecret } from '../secrets'

function assertId(id: unknown): number {
  if (!Number.isInteger(id)) throw new Error('Identificador inválido')
  return id as number
}

export function registerMediaIpc(db: Database, convertedDir: string): MediaQueue {
  const modelsDir = join(app.getPath('userData'), 'whisper-models')
  const binary = () => whisperBinary(process.resourcesPath, app.getAppPath())
  const queue = new MediaQueue({
    db,
    convertedDir,
    whisper: { binary, modelsDir },
    getApiKey: () => getSecret(db, 'groqKey'),
    onChange: (jobs) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.mediaJobsChanged, jobs)
    }
  })

  ipcMain.handle(IPC.mediaJobs, () => queue.list())
  ipcMain.handle(IPC.mediaEnqueue, (_e, kind: MediaJobKind, lessonId: number, language?: unknown) => {
    if (kind !== 'convert' && kind !== 'transcribe') throw new Error('Tarefa inválida')
    return queue.enqueue(kind, assertId(lessonId), typeof language === 'string' ? language : undefined)
  })
  ipcMain.handle(IPC.mediaCancel, (_e, id: number) => queue.cancel(assertId(id)))
  ipcMain.handle(IPC.mediaClearFinished, () => queue.clearFinished())
  ipcMain.handle(IPC.mediaCancelAll, () => queue.cancelAll())

  // Shadowing: a gravação da voz só é reconhecida aqui no computador, nunca enviada a um serviço.
  ipcMain.handle(IPC.mediaCheckSpeech, async (_e, audio: unknown, language: unknown) => {
    if (!(audio instanceof Uint8Array) || !audio.length || audio.length > 20_000_000) throw new Error('Gravação inválida')
    const program = binary()
    const installed = await installedModels(modelsDir)
    const chosen = getSettings(db).builtinWhisperModel
    const model = installed.includes(chosen) ? chosen : installed[0]
    if (!program || !model) throw new Error('Para conferir a sua fala, baixe um modelo em Configurações → Vídeo e transcrição')
    const dir = await mkdtemp(join(tmpdir(), 'tramotak-fala-'))
    try {
      const file = join(dir, 'fala.webm')
      await writeFile(file, audio)
      const segments = await transcribeLocal(file, {
        binary: program,
        model: modelPath(modelsDir, model),
        language: typeof language === 'string' && /^[a-z]{2,3}$/.test(language) ? language : '',
        durationSec: null
      })
      return segments.map((s) => s.text).join(' ')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  // ── Modelos do Whisper embutido ──
  let downloading: { model: WhisperModelId; controller: AbortController } | null = null
  const sendProgress = (p: { model: WhisperModelId; fraction: number; done: boolean; error: string | null }) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.whisperProgress, p)
  }
  ipcMain.handle(IPC.whisperStatus, async () => ({
    available: binary() !== null,
    installed: await installedModels(modelsDir),
    downloading: downloading?.model ?? null
  }))
  ipcMain.handle(IPC.whisperDownload, async (_e, model: WhisperModelId) => {
    modelInfo(model)
    if (downloading) throw new Error('Já existe um modelo sendo baixado')
    const controller = new AbortController()
    downloading = { model, controller }
    let last = 0
    try {
      await downloadModel(
        modelsDir,
        model,
        (fraction) => {
          if (Date.now() - last < 200) return
          last = Date.now()
          sendProgress({ model, fraction, done: false, error: null })
        },
        controller.signal
      )
      sendProgress({ model, fraction: 1, done: true, error: null })
    } catch (error) {
      sendProgress({ model, fraction: 0, done: true, error: error instanceof Error ? error.message : String(error) })
      throw error
    } finally {
      downloading = null
    }
  })
  ipcMain.handle(IPC.whisperCancelDownload, () => downloading?.controller.abort())
  ipcMain.handle(IPC.whisperDelete, async (_e, model: WhisperModelId) => {
    await rm(modelPath(modelsDir, model), { force: true })
  })
  ipcMain.handle(IPC.mediaRetryFailed, () => queue.retryFailed())

  /** Transcrever o curso inteiro (`countOnly`: só diz quantas aulas faltam). */
  ipcMain.handle(IPC.mediaTranscribeCourse, (_e, courseId: number, countOnly: boolean) => {
    const ids = (
      db
        .prepare(
          `SELECT l.id FROM lessons l LEFT JOIN transcripts t ON t.lesson_id = l.id
            WHERE l.course_id = ? AND l.kind = 'video' AND t.lesson_id IS NULL ORDER BY l.module_id IS NOT NULL, l.module_id, l.position`
        )
        .all(assertId(courseId)) as { id: number }[]
    ).map((r) => r.id)
    return countOnly ? ids.length : queue.enqueueMany('transcribe', ids)
  })

  /** Compatibilidade do arquivo original da aula (o que precisaria para tocar). */
  ipcMain.handle(IPC.mediaProbe, async (_e, lessonId: number): Promise<Compatibility & { converted: boolean }> => {
    const id = assertId(lessonId)
    // Vídeo no Drive: não dá para inspecionar sem baixar; deixa o player tentar e conta com o erro dele.
    if (remoteFileOfLesson(db, id)) {
      // Do Drive não se lê o formato antes de baixar; MPEG-TS é o caso certo de não tocar.
      const { relPath } = db.prepare('SELECT rel_path AS relPath FROM lessons WHERE id = ?').get(id) as { relPath: string }
      const ts = /\.ts$/i.test(relPath) && getConversion(db, id) === null
      return ts
        ? { playable: false, plan: 'remux', reason: 'Formato MPEG-TS não suportado', converted: false }
        : { playable: true, plan: 'none', reason: '', converted: false }
    }
    const info = await probe(lessonFilePath(db, id))
    return { ...info.compatibility, converted: getConversion(db, id) !== null }
  })

  /** Verifica todos os vídeos de um curso e devolve os que não tocam (e ainda não foram convertidos). */
  ipcMain.handle(IPC.mediaCheckCourse, async (_e, courseId: number) => {
    const out: { lessonId: number; title: string; reason: string; plan: string; hevcOnly?: boolean }[] = []
    let checked = 0
    for (const lesson of courseVideoLessons(db, assertId(courseId))) {
      checked++
      if (lesson.convertedFile || remoteFileOfLesson(db, lesson.id)) continue
      try {
        const info = await probe(lessonFilePath(db, lesson.id))
        if (!info.compatibility.playable) out.push({ lessonId: lesson.id, title: lesson.title, reason: info.compatibility.reason, plan: info.compatibility.plan, hevcOnly: info.compatibility.hevcOnly })
      } catch (error) {
        out.push({ lessonId: lesson.id, title: lesson.title, reason: error instanceof Error ? error.message : 'Ilegível', plan: 'none' })
      }
    }
    return { checked, incompatible: out }
  })

  /** Volta a tocar o arquivo original e apaga a cópia convertida. */
  ipcMain.handle(IPC.mediaRemoveConversion, async (_e, lessonId: number) => {
    const id = assertId(lessonId)
    const conversion = getConversion(db, id)
    setConversion(db, id, null)
    if (conversion) await rm(join(convertedDir, conversion.file), { force: true })
  })

  ipcMain.handle(IPC.mediaStorage, (_e, clean: boolean) => conversionStorage(db, convertedDir, Boolean(clean)))
  ipcMain.handle(IPC.transcriptGet, (_e, lessonId: number) => getTranscript(db, assertId(lessonId)))
  ipcMain.handle(IPC.transcriptDelete, (_e, lessonId: number) => deleteTranscript(db, assertId(lessonId)))

  ipcMain.handle(IPC.secretsSetGroqKey, (_e, key: string | null) => setSecret(db, 'groqKey', typeof key === 'string' ? key : null))
  ipcMain.handle(IPC.secretsHasGroqKey, () => hasSecret(db, 'groqKey'))
  ipcMain.handle(IPC.openFfmpegLicense, async () => {
    const error = await shell.openPath(`${ffmpegPath()}.LICENSE`)
    if (error) throw new Error(error)
  })

  return queue
}
