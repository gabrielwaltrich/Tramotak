import { randomBytes } from 'node:crypto'
import { SYNC_REHYDRATE_SQL } from '../db/syncTriggers'
import { transaction, type Database } from '../db/database'
import { setInternal } from '../db/settings'
import { reloadSyncState } from './state'

/**
 * Chamado quando o banco acabou de ser restaurado de um backup (docs/SYNC.md §7). O backup traz o id e a pasta de
 * sincronização do aparelho que o gerou, e dois aparelhos com o mesmo id nunca se enxergam. Aqui o banco vira um
 * dispositivo novo: id novo, pasta nova (a antiga passa a ser lida como a de qualquer outro dispositivo, o que devolve
 * as edições feitas depois do backup), cursores zerados e todo o estado marcado para envio.
 */
export function startNewSyncIdentity(db: Database): string {
  const id = randomBytes(16).toString('hex')
  transaction(db, () => {
    setInternal(db, 'sync.deviceId', id)
    setInternal(db, 'sync.folderId', null)
    db.exec('DELETE FROM sync_cursors; DELETE FROM sync_devices;')
    db.exec(SYNC_REHYDRATE_SQL) // imutáveis (revisões, sessões) só guardam o carimbo: o conteúdo volta das tabelas
    db.exec('UPDATE sync_log SET sent = 0')
  })
  reloadSyncState(db)
  return id
}
