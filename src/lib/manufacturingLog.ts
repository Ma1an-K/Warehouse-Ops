import { formatMelbourneTime } from './payweek'

/** One manufacturing record as the log reads it, straight from the table. */
export type LogRecord = {
  id: string
  created_at: string
  quantity: number
  size_code: string | null
  source: 'manual' | 'wrap_inferred'
  product_name: string | null
  actor_name: string | null
}

export type LogRow = {
  id: string
  key: string
  time: string
  who: string
  product: string
  size: string
  quantity: number
  /** True for runs the system inferred from a wrap rather than someone recording them. */
  fromWrap: boolean
}

/** The day's boxes, wrap-inferred included — the same figure the Made report shows. */
export const logTotal = (rows: LogRow[]): number => rows.reduce((n, r) => n + r.quantity, 0)

/**
 * Records into display rows, newest first — the run that just went through is at
 * the top, where someone checking on the day's work looks first.
 *
 * `actor` is nullable — it was added to the table in July 2026, so anything older
 * has no name and never will. Within the seven days this page covers that can't
 * happen, but a row with no one against it must still be readable rather than
 * blank, so it reads as unknown.
 */
export function buildLogRows(records: LogRecord[]): LogRow[] {
  return [...records]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((r, i) => ({
      id: r.id,
      key: `${r.created_at}-${i}`,
      time: formatMelbourneTime(r.created_at),
      who: r.actor_name ?? '—',
      product: r.product_name ?? '(removed product)',
      size: r.size_code ?? '',
      quantity: r.quantity,
      fromWrap: r.source === 'wrap_inferred',
    }))
}
