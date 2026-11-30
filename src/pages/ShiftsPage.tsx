import { useState } from 'react'
import { addDays, formatDay, melbourneToday, weekDays, weekStart } from '../lib/payweek'
import { useMyShifts, type Shift } from '../lib/shifts'
import { LogHoursDialog } from './LogHoursDialog'

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)

/** Unique days worked and total hours. A day counts once it has a computed total. */
function summarise(rows: Shift[]) {
  const done = rows.filter((r) => r.total_hours !== null && r.total_hours > 0)
  const days = new Set(done.map((r) => r.work_date)).size
  const hours = done.reduce((sum, r) => sum + (r.total_hours ?? 0), 0)
  return { days, hours: Math.round(hours * 100) / 100 }
}

/** A ten-hour day fills the bar; anything longer fills it too. */
const BAR_FULL_HOURS = 10

export function ShiftsPage() {
  const today = melbourneToday()
  const thisWeek = weekStart(today)
  const [start, setStart] = useState(thisWeek)
  const [dialogDate, setDialogDate] = useState<string | null>(null)

  const days = weekDays(start)
  const week = useMyShifts(start, days[6])
  const month = useMyShifts(addDays(today, -29), today)

  const weekRows = week.data ?? []
  const weekSum = summarise(weekRows)
  const monthSum = summarise(month.data ?? [])
  const shiftFor = (d: string) => weekRows.find((r) => r.work_date === d)
  const range = `${formatDay(start)} – ${formatDay(days[6])}`

  return (
    <div className="pb-8">
      <div className="page-head flex items-center justify-between gap-2">
        <h1 className="page-title">Shifts</h1>
        {/* The one thing anyone opens this page to do, always within thumb reach. */}
        <button type="button" onClick={() => setDialogDate(today)}
          className="btn btn-primary btn-sm">Log hours</button>
      </div>

      <div className="space-y-4 p-4">
        <section aria-label="week summary" className="card p-4">
          <p className="section-label">{start === thisWeek ? 'This week' : 'Week of'} · {range}</p>
          <p className="mt-2 flex items-baseline gap-2">
            <span className="stat-num">{weekSum.hours}</span>
            <span className="muted">hours</span>
          </p>
          <p className="mt-1 text-sm muted">{weekSum.days} {weekSum.days === 1 ? 'day' : 'days'} worked</p>
        </section>

        <p aria-label="month summary" className="text-sm muted">
          Last 30 days: <span className="num font-medium text-[var(--ink)]">{monthSum.hours}</span> hours
          over <span className="num font-medium text-[var(--ink)]">{monthSum.days}</span> days
        </p>

        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="previous week" onClick={() => setStart(addDays(start, -7))}
            className="btn btn-secondary btn-sm">‹</button>
          <span className="text-sm font-medium">{range}</span>
          <button type="button" aria-label="next week" disabled={start >= thisWeek}
            onClick={() => setStart(addDays(start, 7))}
            className="btn btn-secondary btn-sm">›</button>
        </div>

        <ul className="card divide-y divide-[var(--line)]">
          {days.map((d) => {
            const s = shiftFor(d)
            const label = formatDay(d)
            const hours = s?.total_hours ?? null
            const isToday = d === today
            return (
              <li key={d} className={`flex items-center gap-3 px-3 py-2 ${isToday ? 'bg-[var(--accent-soft)]' : ''}`}>
                <span className="w-[5.5rem] shrink-0">
                  <span className="block text-sm font-medium">{label}</span>
                  {isToday && (
                    <span className="block text-[0.6875rem] uppercase tracking-wide text-[var(--accent-ink)]">Today</span>
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="num block text-sm muted">
                    {s?.time_in && s?.time_out ? `${hhmm(s.time_in)} – ${hhmm(s.time_out)}` : 'No hours logged'}
                  </span>
                  {/* Shown back to the person who wrote it: a note they can't see is
                      a note they can't correct before payroll reads it. */}
                  {s?.notes && <span className="block truncate text-xs muted">{s.notes}</span>}
                  {/* The bar tells a light day and a long one apart at a glance,
                      which a column of numbers alone does not. */}
                  <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-[var(--line)]">
                    <span className="block h-1.5 rounded-full bg-[var(--accent)]"
                      style={{ width: `${Math.min(100, ((hours ?? 0) / BAR_FULL_HOURS) * 100)}%` }} />
                  </span>
                </span>

                <span className="num w-14 shrink-0 text-right font-semibold">
                  {hours != null ? `${hours} h` : '—'}
                </span>

                <button type="button" aria-label={`${s ? 'edit' : 'add'} ${label}`}
                  onClick={() => setDialogDate(d)} className="btn btn-ghost btn-sm shrink-0">
                  {s ? 'Edit' : 'Add'}
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {dialogDate && (
        <LogHoursDialog date={dialogDate} existing={shiftFor(dialogDate)} today={today}
          onDone={() => setDialogDate(null)} />
      )}
    </div>
  )
}
