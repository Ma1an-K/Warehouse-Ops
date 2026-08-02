import { useState } from 'react'
import { hoursBetween } from '../lib/payweek'
import { useLogShift, type Shift } from '../lib/shifts'
import { ConfirmDialog } from './ConfirmDialog'

// Postgres returns times as HH:MM:SS; the input wants HH:MM.
const toInputTime = (t: string | null) => (t ? t.slice(0, 5) : '')

export function LogHoursDialog({ date, existing, today, onDone }: {
  date: string; existing: Shift | undefined; today: string; onDone: () => void
}) {
  const log = useLogShift()
  const [workDate, setWorkDate] = useState(date)
  const [timeIn, setTimeIn] = useState(toInputTime(existing?.time_in ?? null))
  const [timeOut, setTimeOut] = useState(toInputTime(existing?.time_out ?? null))
  const [error, setError] = useState<string | null>(null)

  const total = hoursBetween(timeIn, timeOut)

  async function submit() {
    setError(null)
    if (!workDate) { setError('Pick a date.'); return }
    if (workDate > today) { setError("You can't log hours for a future date."); return }
    if (!timeIn || !timeOut) { setError('Enter both a start and a finish time.'); return }
    if (total === null) {
      setError("Finish time must be after start time. Overnight shifts aren't supported — log them as two days.")
      return
    }
    try {
      await log.mutateAsync({ work_date: workDate, time_in: timeIn, time_out: timeOut })
    } catch { setError('Something went wrong — try again.'); return }
    onDone()
  }

  return (
    <ConfirmDialog
      title="Log hours"
      confirmLabel={existing ? 'Update hours' : 'Log hours'}
      busy={log.isPending}
      onCancel={onDone}
      onConfirm={submit}
      body={
        <div className="space-y-3">
          <label className="block">Date
            <input aria-label="work date" type="date" max={today} value={workDate}
              onChange={(e) => { setWorkDate(e.target.value); setError(null) }}
              className="field mt-1 block w-full" /></label>
          <label className="block">Time in
            <input aria-label="time in" type="time" value={timeIn}
              onChange={(e) => { setTimeIn(e.target.value); setError(null) }}
              className="field mt-1 block w-36" /></label>
          <label className="block">Time out
            <input aria-label="time out" type="time" value={timeOut}
              onChange={(e) => { setTimeOut(e.target.value); setError(null) }}
              className="field mt-1 block w-36" /></label>
          <p className="font-medium">{total === null ? 'Total: —' : `Total: ${total} hours`}</p>
          {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        </div>
      } />
  )
}
