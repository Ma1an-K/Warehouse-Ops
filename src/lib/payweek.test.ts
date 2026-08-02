import { addDays, addMonths, weekStart, weekDays, formatDay, hoursBetween } from './payweek'

test('weekStart snaps back to Thursday', () => {
  expect(weekStart('2026-07-23')).toBe('2026-07-23') // a Thursday stays put
  expect(weekStart('2026-07-24')).toBe('2026-07-23') // Friday
  expect(weekStart('2026-07-26')).toBe('2026-07-23') // Sunday
  expect(weekStart('2026-07-29')).toBe('2026-07-23') // Wednesday, last day of the week
  expect(weekStart('2026-07-30')).toBe('2026-07-30') // next Thursday starts a new week
})

test('a week is seven days, Thursday to Wednesday, weekends included', () => {
  const days = weekDays('2026-07-23')
  expect(days).toHaveLength(7)
  expect(days[0]).toBe('2026-07-23')
  expect(days[6]).toBe('2026-07-29')
  expect(days).toContain('2026-07-25') // Saturday
  expect(days).toContain('2026-07-26') // Sunday
})

test('addDays crosses month and year boundaries', () => {
  expect(addDays('2026-07-31', 1)).toBe('2026-08-01')
  expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  expect(addDays('2026-07-23', 29)).toBe('2026-08-21')
})

test('addDays is unaffected by daylight saving', () => {
  // Melbourne DST ends 5 Apr 2026 and starts 4 Oct 2026; a naive local Date would slip a day.
  expect(addDays('2026-04-04', 1)).toBe('2026-04-05')
  expect(addDays('2026-10-03', 1)).toBe('2026-10-04')
})

test('formatDay renders a short weekday and date', () => {
  expect(formatDay('2026-07-23')).toBe('Thu 23 Jul')
  expect(formatDay('2026-07-26')).toBe('Sun 26 Jul')
})

test('hoursBetween computes decimal hours, rejecting non-forward times', () => {
  expect(hoursBetween('07:00', '14:30')).toBe(7.5)
  expect(hoursBetween('09:00', '17:00')).toBe(8)
  expect(hoursBetween('09:15', '09:45')).toBe(0.5)
  expect(hoursBetween('17:00', '09:00')).toBeNull() // overnight is unsupported
  expect(hoursBetween('09:00', '09:00')).toBeNull()
  expect(hoursBetween('', '17:00')).toBeNull()
})

test('addMonths clamps to the end of a shorter month', () => {
  expect(addMonths('2026-03-31', -1)).toBe('2026-02-28') // February has 28 days in 2026
  expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')  // leap year
})

test('addMonths crosses year boundaries', () => {
  expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
  expect(addMonths('2026-01-15', -1)).toBe('2025-12-15')
  expect(addMonths('2026-07-30', -12)).toBe('2025-07-30')
})

test('addMonths keeps an ordinary day unchanged', () => {
  expect(addMonths('2026-07-15', 1)).toBe('2026-08-15')
  expect(addMonths('2026-07-15', -1)).toBe('2026-06-15')
})
