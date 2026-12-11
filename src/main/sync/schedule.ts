import { newCardState, type CardState, type SchedulingState } from '@shared/srs'
import type { Database } from '../db/database'

/**
 * Ponto de partida do agendamento de uma carta (docs/SYNC.md §5). A maioria das cartas começa "nova" e o estado é a
 * repetição das revisões. Cartas cujo estado as revisões não explicam (pacote importado, carta reiniciada) guardam o
 * estado de partida e `at`: só as revisões *depois* de `at` entram na repetição.
 */
export interface SchedBase extends SchedulingState {
  at: number
}

const STATES = new Set<CardState>(['new', 'learning', 'review', 'relearning'])
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Lê o `base` de um `put` de carta (ou do banco); `null` se ausente ou estragado. */
export function parseBase(value: unknown): SchedBase | null {
  let v = value
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      return null
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const state = o.state
  if (typeof state !== 'string' || !STATES.has(state as CardState)) return null
  const at = finite(o.at)
  if (at === null) return null
  return {
    state: state as CardState,
    step: finite(o.step) ?? 0,
    intervalDays: finite(o.interval) ?? 0,
    due: finite(o.due) ?? 0,
    reps: finite(o.reps) ?? 0,
    lapses: finite(o.lapses) ?? 0,
    lastReviewAt: finite(o.last),
    stability: finite(o.stability),
    difficulty: finite(o.difficulty),
    at
  }
}

export const baseToJson = (b: SchedBase): string =>
  JSON.stringify({ state: b.state, step: b.step, interval: b.intervalDays, due: b.due, reps: b.reps, lapses: b.lapses, last: b.lastReviewAt, stability: b.stability, difficulty: b.difficulty, at: b.at })

export const startState = (base: SchedBase | null): SchedulingState => {
  if (!base) return newCardState()
  const { at: _at, ...state } = base
  void _at
  return state
}

interface CardRow {
  id: number
  syncId: string | null
  state: CardState
  step: number
  intervalDays: number
  due: number
  reps: number
  lapses: number
  lastReviewAt: number | null
  stability: number | null
  difficulty: number | null
  n: number
  lastAt: number
}

const SELECT = `SELECT c.id, c.sync_id AS syncId, c.state, c.step, c.interval_days AS intervalDays, c.due, c.reps, c.lapses,
    c.last_review_at AS lastReviewAt, c.stability, c.difficulty,
    (SELECT COUNT(*) FROM reviews r WHERE r.card_id = c.id) AS n,
    (SELECT COALESCE(MAX(r.reviewed_at), 0) FROM reviews r WHERE r.card_id = c.id) AS lastAt
  FROM cards c WHERE c.sched_base_json IS NULL AND c.reps != (SELECT COUNT(*) FROM reviews r WHERE r.card_id = c.id)`

function capture(db: Database, row: CardRow): void {
  const base: SchedBase = { ...row, at: row.lastAt }
  db.prepare('UPDATE cards SET sched_base_json = ? WHERE id = ?').run(baseToJson(base), row.id)
  // A carta já está no log: o `put` dela passa a levar o ponto de partida (mudança local, com carimbo novo).
  if (row.syncId) {
    db.prepare(`UPDATE sync_log SET d = json_set(d, '$.base', json(?)), hlc = sync_hlc(), sent = 0 WHERE e = 'card' AND k = ? AND op = 'put' AND d IS NOT NULL`).run(
      baseToJson(base),
      row.syncId
    )
  }
}

/** Cartas cujo estado as revisões não explicam e que ainda não têm ponto de partida: grava-o. Devolve quantas. */
export function captureSchedBases(db: Database): number {
  const rows = db.prepare(SELECT).all() as unknown as CardRow[]
  for (const row of rows) capture(db, row)
  return rows.length
}

/** Idem para uma carta só (antes de uma revisão remota entrar e mudar o que `reps` diz). */
export function captureSchedBase(db: Database, cardId: number): void {
  const row = db.prepare(`${SELECT} AND c.id = ?`).get(cardId) as unknown as CardRow | undefined
  if (row) capture(db, row)
}
