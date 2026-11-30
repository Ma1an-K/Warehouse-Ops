import { useState } from 'react'
import { addDays, addMonths, formatDay, melbourneToday, weekDays, weekStart } from '../lib/payweek'
import { useShiftsInRange, useManufacturedBetween, useActiveUsers, useSetTimesheetVisibility } from '../lib/timesheets'
import { ConfirmDialog } from './ConfirmDialog'
import { useProductsInCatalogueOrder } from '../lib/products'
import { downloadTimesheetWorkbook } from '../lib/timesheetWorkbook'

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '')

/** `30/07/2026` — the format the accountant's workbook uses. */
const auDate = (date: string) => {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

const weekdayName = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })

export function TimesheetExport() {
  const today = melbourneToday()
  const thisWeek = weekStart(today)
  const [from, setFrom] = useState(thisWeek)
  const [userId, setUserId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [managing, setManaging] = useState(false)

  const days = weekDays(from)
  const to = days[6]

  const { data: allUsers } = useActiveUsers()
  const setVisibility = useSetTimesheetVisibility()
  // Hidden people are only hidden from these pills — the export still covers
  // anyone who worked, so nobody can be dropped from payroll by accident.
  const users = (allUsers ?? []).filter((u) => u.show_in_timesheets)
  const { data: shifts } = useShiftsInRange(from, to)
  const { data: records } = useManufacturedBetween(from, to)
  const { data: products } = useProductsInCatalogueOrder()

  // Default to the first employee once the list arrives, without an effect.
  const selected = users.some((u) => u.id === userId) ? userId : (users[0]?.id ?? '')
  const mine = (shifts ?? []).filter((s) => s.user_id === selected)
  const byDate = new Map(mine.map((s) => [s.work_date, s]))
  const weekTotal = Math.round(mine.reduce((sum, s) => sum + (s.total_hours ?? 0), 0) * 100) / 100

  const worked = new Set((shifts ?? []).filter((s) => s.total_hours !== null).map((s) => s.user_id))
  const madeDays = new Set((records ?? []).map((r) => r.made_on))

  const atThisWeek = from >= thisWeek
  // Jumping forward stops at the current pay week rather than running into the future.
  const go = (next: string) => { setError(null); setFrom(next > thisWeek ? thisWeek : next) }
  const jump = 'btn btn-secondary btn-sm disabled:opacity-40'

  const selectedName = users.find((u) => u.id === selected)?.name ?? ''

  async function generate(scope: 'person' | 'everyone') {
    setError(null)
    setBusy(true)
    try {
      await downloadTimesheetWorkbook({
        from, to, shifts: shifts ?? [], records: records ?? [], products: products ?? [],
        // A personal timesheet is one sheet; the accountant's weekly workbook also
        // carries a sheet per manufacturing day, as their existing file does.
        ...(scope === 'person'
          ? { onlyUserId: selected, includeManufacturing: false, personName: selectedName }
          : { includeManufacturing: true }),
      })
    } catch {
      setError("Couldn't build the workbook — try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <button type="button" aria-label="previous month" onClick={() => go(weekStart(addMonths(from, -1)))}
          className={jump}>« month</button>
        <button type="button" aria-label="previous week" onClick={() => go(addDays(from, -7))}
          className={jump}>‹ week</button>
        <span className="px-2 font-medium">{formatDay(from)} – {formatDay(to)}</span>
        <button type="button" aria-label="next week" disabled={atThisWeek}
          onClick={() => go(addDays(from, 7))} className={jump}>week ›</button>
        <button type="button" aria-label="next month" disabled={atThisWeek}
          onClick={() => go(weekStart(addMonths(from, 1)))} className={jump}>month »</button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {users.map((u) => (
            <button key={u.id} type="button" aria-label={`show ${u.name}`}
              aria-pressed={u.id === selected}
              onClick={() => { setUserId(u.id); setError(null) }}
              className={`pill ${u.id === selected ? 'pill-active' : ''}`}>
              {u.name}
            </button>
          ))}
          <button type="button" onClick={() => setManaging(true)}
            className="rounded-full border border-dashed border-[var(--line-strong)] px-3 py-1 text-sm muted">
            Manage people
          </button>
        </div>

        <div className="flex flex-col items-end gap-1">
          <span aria-label="export summary" className="text-sm muted">
            {worked.size} {worked.size === 1 ? 'employee' : 'employees'} · {madeDays.size} manufacturing{' '}
            {madeDays.size === 1 ? 'day' : 'days'}
          </span>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => generate('person')} disabled={busy || !selected}
              className="btn btn-secondary btn-sm">
              {busy ? 'Building…' : `Download ${selectedName || 'employee'}`}
            </button>
            <button type="button" onClick={() => generate('everyone')} disabled={busy}
              className="btn btn-primary btn-sm">
              {busy ? 'Building…' : 'Download everyone'}
            </button>
          </div>
        </div>
      </div>

      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}

      {managing && (
        <ConfirmDialog
          title="Who appears on Timesheets"
          confirmLabel="Done"
          onCancel={() => setManaging(false)}
          onConfirm={() => setManaging(false)}
          body={
            <div className="space-y-2">
              <p className="muted">
                Untick anyone who doesn't log hours. This only hides them here — the
                downloaded workbook still includes everyone who worked.
              </p>
              <ul className="divide-y">
                {(allUsers ?? []).map((u) => (
                  <li key={u.id} className="py-1">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" aria-label={`include ${u.name}`}
                        checked={u.show_in_timesheets}
                        onChange={(e) => setVisibility.mutate({ userId: u.id, show: e.target.checked })} />
                      {u.name}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          } />
      )}

      <div className="overflow-x-auto">
        <table className="grid-table ruled">
          <thead>
            <tr >
              <th className="px-2 py-1">Date</th>
              <th className="px-2 py-1">Day</th>
              <th className="cell-num">Time in</th>
              <th className="cell-num">Time out</th>
              <th className="cell-num">Total_hours</th>
              <th className="px-2 py-1">Notes</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const s = byDate.get(d)
              return (
                <tr key={d} >
                  <td className="px-2 py-1">{auDate(d)}</td>
                  <td className="px-2 py-1">{weekdayName(d)}</td>
                  <td className="cell-num">{hhmm(s?.time_in ?? null)}</td>
                  <td className="cell-num">{hhmm(s?.time_out ?? null)}</td>
                  <td className="cell-num">{s?.total_hours ?? ''}</td>
                  <td className="px-2 py-1">{s?.notes ?? ''}</td>
                </tr>
              )
            })}
            <tr className="font-medium">
              <td colSpan={4} />
              <td aria-label="week total" className="border border-[var(--line-strong)] px-2 py-1 text-right">
                Week total: {weekTotal}
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
