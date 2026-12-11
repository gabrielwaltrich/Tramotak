import type { Database } from '../db/database'

/**
 * "Sair da biblioteca deste aparelho" não é "apagar" (docs/SYNC.md §6): quando o curso (ou uma aula) deixa de existir
 * aqui, as anotações e o progresso dele não geram exclusão para os outros dispositivos. Em vez disso, a última versão de
 * cada um vai para `sync_deferred` e volta sozinha quando o curso for importado de novo (`retryDeferred`).
 * `sync_log` não muda: continua sendo a versão da linha, e o que ainda não foi enviado segue para a fila de envio.
 */
export function parkSyncRows(db: Database, courseRoot: string, relPaths?: string[]): number {
  if (!courseRoot.startsWith('gdrive:')) return 0
  const rows = db
    .prepare(
      `SELECT e, k, op, hlc, d FROM sync_log
        WHERE op = 'put' AND d IS NOT NULL
          AND ((e = 'note' AND json_extract(d, '$.lesson.c') = ?1) OR (e = 'lesson_progress' AND json_extract(d, '$.c') = ?1))`
    )
    .all(courseRoot) as unknown as { e: string; k: string; op: string; hlc: string; d: string }[]
  const only = relPaths ? new Set(relPaths) : null
  const park = db.prepare(
    `INSERT INTO sync_deferred (e, k, op, hlc, d) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (e, k) DO UPDATE SET op = excluded.op, hlc = excluded.hlc, d = excluded.d WHERE excluded.hlc > sync_deferred.hlc`
  )
  let parked = 0
  for (const row of rows) {
    if (only) {
      const d = JSON.parse(row.d) as { lesson?: { r?: string }; r?: string }
      const rel = row.e === 'note' ? d.lesson?.r : d.r
      if (typeof rel !== 'string' || !only.has(rel)) continue
    }
    park.run(row.e, row.k, row.op, row.hlc, row.d)
    parked++
  }
  return parked
}
