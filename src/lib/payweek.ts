// Pay-week arithmetic. Dates are plain YYYY-MM-DD calendar strings, parsed as UTC
// midnight so daylight saving can never shift a day. "Today" is Melbourne's today,
// not the browser's — a worker logging at 8am must not land on yesterday.

const THURSDAY = 4 // Date.getUTCDay(): 0 = Sunday

export const melbourneToday = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** The Thursday on or before `date` — the first day of its pay week. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, -((dow - THURSDAY + 7) % 7))
}

/** All seven days of the pay week beginning at `start`, weekends included. */
export const weekDays = (start: string): string[] =>
  Array.from({ length: 7 }, (_, i) => addDays(start, i))

export function formatDay(date: string): string {
  // en-GB, not en-AU: this ICU build renders en-AU's `month: 'short'` as "July".
  return new Date(`${date}T00:00:00Z`)
    .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .replace(',', '')
}

/**
 * The clock time of an instant, in Melbourne — 24-hour, so an afternoon run can't
 * be mistaken for a morning one. The stored value is a timestamptz, which the
 * browser would otherwise render in whatever zone the laptop happens to be in.
 */
export function formatMelbourneTime(at: string): string {
  return new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Australia/Melbourne',
  })
}

/** Decimal hours between two HH:MM times, or null if not a forward interval. */
export function hoursBetween(timeIn: string, timeOut: string): number | null {
  const mins = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t)
    if (!m) return null
    const h = Number(m[1]), mi = Number(m[2])
    if (h > 23 || mi > 59) return null
    return h * 60 + mi
  }
  const a = mins(timeIn), b = mins(timeOut)
  if (a === null || b === null || b <= a) return null
  return Math.round(((b - a) / 60) * 100) / 100
}

/**
 * Calendar-month arithmetic on YYYY-MM-DD, clamping the day to the target month's
 * length so 31 March minus one month is 28 February rather than rolling into March.
 */
export function addMonths(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  const target = d.getUTCMonth() + n
  const year = d.getUTCFullYear() + Math.floor(target / 12)
  const month = ((target % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))).toISOString().slice(0, 10)
}
