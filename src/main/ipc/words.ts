import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { NewWord } from '@shared/words'
import type { Database } from '../db/database'
import { deleteWord, listWords, saveWord, updateWord } from '../db/words'

const assertId = (value: unknown): number => {
  if (!Number.isInteger(value) || (value as number) <= 0) throw new Error('Identificador inválido')
  return value as number
}

export function registerWordsIpc(db: Database): void {
  ipcMain.handle(IPC.wordsList, () => listWords(db))
  ipcMain.handle(IPC.wordsSave, (_e, input: NewWord) => saveWord(db, input))
  ipcMain.handle(IPC.wordsUpdate, (_e, id: unknown, patch: { meaning?: unknown; learned?: unknown }) => updateWord(db, assertId(id), patch))
  ipcMain.handle(IPC.wordsDelete, (_e, id: unknown) => deleteWord(db, assertId(id)))
}
