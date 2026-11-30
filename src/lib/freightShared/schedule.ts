// When a scheduled call does a run. pg_cron calls every five minutes in UTC;
// this decides from Melbourne time, so daylight saving stays out of the cron
// expression: every call between 6am and 8pm Monday to Friday, otherwise only
// the call on the hour. "Check now" always runs.
// Pure: no imports, no Deno globals, and the caller passes the time.

export type Trigger = 'schedule' | 'manual'

const CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Australia/Melbourne', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const OPENS = 6
const CLOSES = 20
// The calls are five minutes apart, so the one on the hour is the one in its first five minutes,
// however late pg_net delivers it.
const ON_THE_HOUR = 5

/** The weekday (0 = Sunday), hour and minute in Melbourne. */
export function melbourneClock(now: Date): { weekday: number; hour: number; minute: number } {
  const parts: Record<string, string> = {}
  for (const p of CLOCK.formatToParts(now)) parts[p.type] = p.value
  return { weekday: WEEKDAYS.indexOf(parts.weekday), hour: Number(parts.hour) % 24, minute: Number(parts.minute) }
}

/** 6am to 8pm, Monday to Friday, Melbourne time. The app's health line warns only inside these hours too. */
export function inBusinessHours(now: Date): boolean {
  const { weekday, hour } = melbourneClock(now)
  return weekday >= 1 && weekday <= 5 && hour >= OPENS && hour < CLOSES
}

export function shouldRun(now: Date, trigger: Trigger): boolean {
  if (trigger === 'manual') return true
  return inBusinessHours(now) || melbourneClock(now).minute < ON_THE_HOUR
}
