import writeXlsxFile, { type Sheet } from 'write-excel-file/browser'
import { addDays, formatDay } from './payweek'
import { buildMadeGrid, MADE_SIZES } from './manufacturedGrid'
import type { ShiftRow, MadeDayRecord } from './timesheets'

const border = { borderStyle: 'thin' as const, borderColor: '#c9ced6' }
const head = (value: string) => ({ ...border, value, fontWeight: 'bold' as const })

/** Excel stores a time of day as a fraction of 24 hours: 10:30 → 0.4375. */
export function timeFraction(t: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '')
  if (!m) return null
  return (Number(m[1]) * 60 + Number(m[2])) / 1440
}

/** `18/06/2026` — the format the accountant's existing workbook uses. */
function auDate(date: string): string {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

/** Just the weekday name: `Thursday`. */
function weekdayName(date: string): string {
  return new Date(`${date}T00:00:00Z`)
    .toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
}

/** Every date in an inclusive range. */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/**
 * Excel caps a sheet name at 31 characters. The accountant's existing workbook
 * has names cut mid-word ("Thursday 2026-06-18 Manufacturi") because of it, so we
 * use the short weekday: "Thu 2026-06-18 Manufacturing" is 28.
 */
export function manufacturingSheetName(date: string): string {
  const short = formatDay(date).split(' ')[0] // "Thu 18 Jun" → "Thu"
  return `${short} ${date} Manufacturing`.slice(0, 31)
}

export type TimesheetArgs = {
  from: string
  to: string
  shifts: ShiftRow[]
  records: MadeDayRecord[]
  products: { id: string; name: string }[]
  /** Limit to one person — a personal timesheet is a single sheet. */
  onlyUserId?: string
  /** The accountant's weekly workbook also carries a sheet per manufacturing day. */
  includeManufacturing?: boolean
}

/**
 * The accountant's workbook: a sheet per employee who worked, then a sheet per day
 * that had manufacturing.
 *
 * Employees come first alphabetically and days chronologically — the example
 * workbook interleaves them, which reads like an artefact of appending sheets in a
 * loop rather than a deliberate order.
 */
export function buildTimesheetSheets({ from, to, shifts, records, products, onlyUserId, includeManufacturing = true }: TimesheetArgs): Sheet<Blob>[] {
  const days = datesBetween(from, to)
  const sheets: Sheet<Blob>[] = []

  // ---- one sheet per employee who worked ----
  const byUser = new Map<string, { name: string; rows: Map<string, ShiftRow> }>()
  for (const s of shifts) {
    if (onlyUserId && s.user_id !== onlyUserId) continue
    if (s.total_hours === null) continue // an incomplete entry is not a worked day
    let u = byUser.get(s.user_id)
    if (!u) { u = { name: s.user_name, rows: new Map() }; byUser.set(s.user_id, u) }
    u.rows.set(s.work_date, s)
  }

  const users = [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name))
  for (const u of users) {
    const data = [
      // Notes sits beside the hours it explains; Approval stays last, as the
      // accountant's template has it — the column they sign moves right by one.
      [head('Date'), head('Day'), head('Time in'), head('Time out'), head('Total_hours'), head('Notes'), head('Approval')],
      ...days.map((d) => {
        const s = u.rows.get(d)
        const inFrac = timeFraction(s?.time_in ?? null)
        const outFrac = timeFraction(s?.time_out ?? null)
        return [
          { ...border, value: auDate(d), type: String },
          { ...border, value: weekdayName(d), type: String },
          inFrac === null ? { ...border } : { ...border, value: inFrac, type: Number, format: 'h:mm' },
          outFrac === null ? { ...border } : { ...border, value: outFrac, type: Number, format: 'h:mm' },
          s?.total_hours == null ? { ...border } : { ...border, value: s.total_hours, type: Number },
          s?.notes ? { ...border, value: s.notes, type: String, wrap: true } : { ...border },
          { ...border }, // Approval — left blank for the accountant, as in the example
        ]
      }),
      // The roadmap asks for a week total; the example workbook has none. It sits in
      // the Total_hours column rather than as a labelled full-width row.
      // Only the Total_hours cell is written — no bordered blanks padding it out.
      [
        null, null, null, null,
        {
          ...border, type: String, fontWeight: 'bold' as const,
          value: `Week total: ${Math.round([...u.rows.values()].reduce((sum, s) => sum + (s.total_hours ?? 0), 0) * 100) / 100}`,
        },
        null,
        null,
      ],
    ]
    sheets.push({ sheet: u.name.slice(0, 31), data, columns: [{ width: 13 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 13 }, { width: 34 }, { width: 11 }] })
  }

  // ---- one sheet per day that had manufacturing ----
  const byDay = new Map<string, MadeDayRecord[]>()
  if (includeManufacturing) {
    for (const r of records) {
      const list = byDay.get(r.made_on)
      if (list) list.push(r); else byDay.set(r.made_on, [r])
    }
  }

  for (const day of [...byDay.keys()].sort()) {
    const grid = buildMadeGrid(products, byDay.get(day) ?? [])
    const data = [
      [head('Products'), ...MADE_SIZES.map((s) => head(s))],
      ...grid.rows.map((r) => [
        { ...border, value: r.product_name, type: String },
        ...r.cells.map((c) => (c === null ? { ...border } : { ...border, value: c, type: Number })),
      ]),
    ]
    sheets.push({ sheet: manufacturingSheetName(day), data, columns: [{ width: 34 }, ...MADE_SIZES.map(() => ({ width: 9 }))] })
  }

  // A workbook with zero sheets is invalid, and a silent no-op would look like a
  // broken button, so say plainly that nothing was found.
  if (sheets.length === 0) {
    sheets.push({
      sheet: 'No data',
      data: [[head('Nothing recorded')], [{ ...border, value: `No hours recorded between ${auDate(from)} and ${auDate(to)}.`, type: String }]],
      columns: [{ width: 70 }],
    })
  }

  return sheets
}

export async function buildTimesheetBlob(args: TimesheetArgs): Promise<Blob> {
  return writeXlsxFile(buildTimesheetSheets(args)).toBlob()
}

/** Strips anything awkward in a filename; names can contain apostrophes and slashes. */
const safeName = (name: string) => name.replace(/[^\w -]/g, '').trim() || 'Employee'

/**
 * `2026-07-30 TimeSheets.xlsx` for everyone, `2026-07-30 Alex Moreau TimeSheet.xlsx` for
 * one person. The date is the week's START, which is what identifies the pay week.
 */
export function timesheetFileName(from: string, personName?: string): string {
  return personName
    ? `${from} ${safeName(personName)} TimeSheet.xlsx`
    : `${from} TimeSheets.xlsx`
}

export async function downloadTimesheetWorkbook(args: TimesheetArgs & { personName?: string }): Promise<void> {
  const blob = await buildTimesheetBlob(args)
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = timesheetFileName(args.from, args.personName)
    a.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
