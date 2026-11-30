import { Fragment, useState } from 'react'
import { addDays, formatDay, melbourneToday } from '../lib/payweek'
import { useManufacturingLog } from '../lib/manufacturing'
import { buildLogRows, logTotal } from '../lib/manufacturingLog'
import { LogRowEditor } from './LogRowEditor'

/** The window this page covers, today included — a week of runs, not a full history. */
const DAYS_BACK = 6

export function ManufacturingLogPage() {
  const today = melbourneToday()
  const [day, setDay] = useState(today)
  const [editing, setEditing] = useState<string | null>(null)

  const { data: records, isLoading, error } = useManufacturingLog(day)
  const rows = buildLogRows(records ?? [])

  const atToday = day >= today
  const atFloor = day <= addDays(today, -DAYS_BACK)
  const step = 'btn btn-secondary btn-sm disabled:opacity-40'

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Manufacturing log</h1>
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" aria-label="previous day" disabled={atFloor}
            onClick={() => setDay(addDays(day, -1))} className={step}>‹ day</button>

          <span className="px-2 font-medium">
            {formatDay(day)}{atToday && <span className="muted"> (today)</span>}
          </span>

          <button type="button" aria-label="next day" disabled={atToday}
            onClick={() => setDay(addDays(day, 1))} className={step}>day ›</button>
        </div>
      </div>

      <div className="space-y-4 p-4">
        {error && <p role="alert" className="text-[var(--danger)]">Couldn't load the log — try again.</p>}
        {isLoading && <p className="muted">Loading…</p>}

        {!isLoading && !error && rows.length === 0 && (
          <p className="muted">Nothing recorded on {formatDay(day)}.</p>
        )}

        {rows.length > 0 && (
          <>
            {/* Five columns don't fit a phone, and a log you have to scroll sideways
                to read the quantity of isn't a log. On a narrow screen the size
                joins the product it belongs to and the column goes; the desk keeps
                its own column, where there is room. */}
            <table className="grid-table">
              <thead>
                <tr>
                  <th className="px-1.5 py-1 sm:px-2">Time</th>
                  <th className="px-1.5 py-1 sm:px-2">Who</th>
                  <th className="px-1.5 py-1 sm:px-2">Product</th>
                  <th className="hidden px-2 py-1 sm:table-cell">Size</th>
                  <th className="px-1.5 py-1 text-right sm:px-2">Boxes</th>
                  <th className="px-1.5 py-1 sm:px-2"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.key}>
                  <tr>
                    <td className="cell-num whitespace-nowrap px-1.5 py-1 !text-left sm:px-2">{r.time}</td>
                    <td className="px-1.5 py-1 sm:px-2">{r.who}</td>
                    <td className="px-1.5 py-1 sm:px-2">
                      {r.product}
                      <span className="muted sm:hidden"> · {r.size}</span>
                      {/* The person against a wrap-inferred row wrapped an order; they
                          did not sit down and record a batch. Saying so stops the log
                          from crediting — or blaming — the wrong work. */}
                      {r.fromWrap && (
                        <span className="ml-2 inline-block whitespace-nowrap rounded border border-[var(--line-strong)] px-1.5 py-0.5 text-[0.6875rem] uppercase tracking-wide text-[var(--muted)]">
                          from wrap
                        </span>
                      )}
                    </td>
                    <td className="hidden px-2 py-1 sm:table-cell">{r.size}</td>
                    <td className="cell-num px-1.5 py-1 sm:px-2">{r.quantity}</td>
                    {/* A wrap-inferred row is the wrapped order's own allocation, so it
                        is corrected on the order, not here. Only a recorded run can be
                        typed wrong, so only a recorded run gets the control. */}
                    <td className="px-1.5 py-1 sm:px-2">
                      {!r.fromWrap && editing !== r.id && (
                        <button type="button" onClick={() => setEditing(r.id)}
                          aria-label={`edit ${r.product} ${r.size}`.trim()}
                          className="btn btn-ghost btn-sm">Edit</button>
                      )}
                    </td>
                  </tr>
                  {editing === r.id && (
                    <tr key={`${r.key}-edit`}>
                      <td colSpan={6} className="px-1.5 py-2 sm:px-2">
                        <LogRowEditor row={r} onClose={() => setEditing(null)} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>

            <p aria-label="day total" className="text-right text-sm font-medium">
              {logTotal(rows)} boxes
            </p>
          </>
        )}
      </div>
    </div>
  )
}
