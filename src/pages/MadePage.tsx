import { useState } from 'react'
import { addDays, addMonths, formatDay, melbourneToday } from '../lib/payweek'
import { useManufacturedOn } from '../lib/manufacturing'
import { useProductsInCatalogueOrder } from '../lib/products'
import { buildMadeGrid } from '../lib/manufacturedGrid'
import { downloadMadeWorkbook } from '../lib/madeWorkbook'

export function MadePage() {
  const today = melbourneToday()
  const [day, setDay] = useState(today)
  const [error, setError] = useState<string | null>(null)

  const { data: products } = useProductsInCatalogueOrder()
  const { data: records, isLoading } = useManufacturedOn(day)

  const grid = buildMadeGrid(products ?? [], records ?? [])
  const atToday = day >= today

  // Jumping forward lands on today rather than overshooting into the future, so
  // "month ›" from last week is useful instead of a no-op.
  const go = (next: string) => { setError(null); setDay(next > today ? today : next) }
  const jump = 'btn btn-secondary btn-sm disabled:opacity-40'

  async function download() {
    setError(null)
    try {
      await downloadMadeWorkbook(grid, day)
    } catch {
      setError("Couldn't build the spreadsheet — try again.")
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" aria-label="previous month" onClick={() => go(addMonths(day, -1))}
            className={jump}>« month</button>
          <button type="button" aria-label="previous week" onClick={() => go(addDays(day, -7))}
            className={jump}>‹ week</button>
          <button type="button" aria-label="previous day" onClick={() => go(addDays(day, -1))}
            className={jump}>‹ day</button>

          <span className="px-2 font-medium">{formatDay(day)}</span>

          <button type="button" aria-label="next day" disabled={atToday}
            onClick={() => go(addDays(day, 1))} className={jump}>day ›</button>
          <button type="button" aria-label="next week" disabled={atToday}
            onClick={() => go(addDays(day, 7))} className={jump}>week ›</button>
          <button type="button" aria-label="next month" disabled={atToday}
            onClick={() => go(addMonths(day, 1))} className={jump}>month »</button>
        </div>
        <span aria-label="day total" className="text-sm font-medium">{grid.total} boxes</span>
        <button type="button" onClick={download}
          className="btn btn-primary btn-sm">Download xlsx</button>
      </div>

      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      {isLoading && <p className="muted">Loading…</p>}

      <div className="overflow-x-auto">
        <table className="grid-table ruled">
          <thead>
            <tr >
              <th className="px-2 py-1">Products</th>
              {grid.sizes.map((s) => (
                <th key={s} className="border-r border-[var(--line-strong)] px-2 py-1 text-right font-medium last:border-r-0">{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((r) => (
              <tr key={r.product_id} >
                <td className="px-2 py-1">{r.product_name}</td>
                {r.cells.map((c, i) => (
                  <td key={grid.sizes[i]} className="border-r border-[var(--line-strong)] px-2 py-1 text-right last:border-r-0">
                    {c === null ? '' : c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
