import { buildTimesheetBlob, buildTimesheetSheets, timeFraction, manufacturingSheetName, timesheetFileName } from './timesheetWorkbook'
import type { ShiftRow, MadeDayRecord } from './timesheets'

const PRODUCTS = [{ id: 'p1', name: 'Citrus Degreaser' }, { id: 'p2', name: 'Neutral Floor Wash' }]

const shift = (user_id: string, user_name: string, work_date: string, time_in: string | null, time_out: string | null, total_hours: number | null, notes: string | null = null): ShiftRow =>
  ({ user_id, user_name, work_date, time_in, time_out, total_hours, notes })

const made = (made_on: string, product_id: string, size_code: string, quantity: number): MadeDayRecord =>
  ({ made_on, product_id, size_code, quantity })

test('Excel time fractions match the accountant workbook', () => {
  expect(timeFraction('10:30')).toBe(0.4375)   // the value in the example file
  expect(timeFraction('12:00')).toBe(0.5)
  expect(timeFraction('18:30')).toBeCloseTo(0.7708333, 6)
  expect(timeFraction('09:00:00')).toBe(0.375) // Postgres returns HH:MM:SS
  expect(timeFraction(null)).toBeNull()
  expect(timeFraction('')).toBeNull()
})

test('manufacturing sheet names fit Excel\'s 31-character limit', () => {
  const name = manufacturingSheetName('2026-06-18')
  expect(name).toBe('Thu 2026-06-18 Manufacturing')
  expect(name.length).toBeLessThanOrEqual(31)
  // every weekday must fit, including the longest
  for (const d of ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-21']) {
    expect(manufacturingSheetName(d).length).toBeLessThanOrEqual(31)
  }
})

test('builds a workbook with an employee sheet and a manufacturing sheet', async () => {
  const blob = await buildTimesheetBlob({
    from: '2026-06-18', to: '2026-06-24',
    shifts: [shift('u1', 'Alex Moreau', '2026-06-18', '10:30', '18:30', 8)],
    records: [made('2026-06-18', 'p1', '20L', 2)],
    products: PRODUCTS,
  })
  expect(blob.size).toBeGreaterThan(0)
  expect(blob.type).toContain('spreadsheet')
})

test('an entirely empty range still yields a valid workbook', async () => {
  // a workbook with zero sheets is invalid, so this must not throw
  const blob = await buildTimesheetBlob({
    from: '2026-06-18', to: '2026-06-24', shifts: [], records: [], products: PRODUCTS,
  })
  expect(blob.size).toBeGreaterThan(0)
})

test('incomplete shifts are not treated as worked days', async () => {
  // a row with no total_hours has no usable times, so the employee gets no sheet
  const blob = await buildTimesheetBlob({
    from: '2026-06-18', to: '2026-06-24',
    shifts: [shift('u1', 'Alex Moreau', '2026-06-18', '10:30', null, null)],
    records: [], products: PRODUCTS,
  })
  // falls through to the "No data" sheet, which is still a valid file
  expect(blob.size).toBeGreaterThan(0)
})

test('several employees and several manufacturing days all build', async () => {
  const blob = await buildTimesheetBlob({
    from: '2026-06-18', to: '2026-06-24',
    shifts: [
      shift('u2', 'Tom', '2026-06-19', '08:00', '16:00', 8),
      shift('u1', 'Alex Moreau', '2026-06-18', '10:30', '18:30', 8),
      shift('u1', 'Alex Moreau', '2026-06-22', '12:00', '18:00', 6),
    ],
    records: [
      made('2026-06-24', 'p2', '5L', 8),
      made('2026-06-18', 'p1', '20L', 2),
      made('2026-06-18', 'p1', '20L', 3),
    ],
    products: PRODUCTS,
  })
  expect(blob.size).toBeGreaterThan(0)
})

// These assert the sheet NAMES, ORDER and CELLS — the blob tests above only prove
// the file is valid, which is how a wrong sheet-name field slipped through once.
const ARGS = {
  from: '2026-06-18', to: '2026-06-24',
  shifts: [
    shift('u2', 'Tom', '2026-06-19', '08:00', '16:00', 8),
    shift('u1', 'Alex Moreau', '2026-06-18', '10:30', '18:30', 8),
    shift('u1', 'Alex Moreau', '2026-06-22', '12:00', '18:00', 6),
  ],
  records: [made('2026-06-24', 'p2', '5L', 8), made('2026-06-18', 'p1', '20L', 2)],
  products: PRODUCTS,
}

test('employees come first alphabetically, then days chronologically', () => {
  expect(buildTimesheetSheets(ARGS).map((s) => s.sheet)).toEqual([
    'Alex Moreau', 'Tom', 'Thu 2026-06-18 Manufacturing', 'Wed 2026-06-24 Manufacturing',
  ])
})

test('an employee sheet lists all seven days, blank where they did not work', () => {
  const alex = buildTimesheetSheets(ARGS)[0]
  // header + 7 days + week total
  expect(alex.data).toHaveLength(9)
  const dates = alex.data.slice(1, 8).map((row) => (row[0] as { value: string }).value)
  expect(dates).toEqual(['18/06/2026', '19/06/2026', '20/06/2026', '21/06/2026', '22/06/2026', '23/06/2026', '24/06/2026'])
  // Thursday worked 10:30-18:30
  const thu = alex.data[1] as { value?: number }[]
  expect(thu[2].value).toBe(0.4375)
  expect(thu[4].value).toBe(8)
  // Friday not worked — no times, no total
  const fri = alex.data[2] as { value?: number }[]
  expect(fri[2].value).toBeUndefined()
  expect(fri[4].value).toBeUndefined()
})

test('the week total sits in the Total_hours column, not a labelled row', () => {
  const alex = buildTimesheetSheets(ARGS)[0]
  const totalRow = alex.data[8] as ({ value?: string | number } | null)[]
  expect(totalRow[0]).toBeNull()                      // no cell at all, not a blank one
  expect(totalRow[4]!.value).toBe('Week total: 14')   // 8 + 6
})

test('a manufacturing sheet carries the product grid for that day only', () => {
  const thu = buildTimesheetSheets(ARGS)[2]
  expect(thu.sheet).toBe('Thu 2026-06-18 Manufacturing')
  const header = thu.data[0] as { value: string }[]
  expect(header.map((c) => c.value)).toEqual(['Products', '500ml', '750ml', '1L', '5L', '10L', '20L'])
  // Citrus Degreaser 20L = 2 on the 18th; Neutral Floor Wash's 5L belongs to the 24th
  const allPurpose = thu.data[1] as { value?: number }[]
  expect(allPurpose[6].value).toBe(2)
  const noRinse = thu.data[2] as { value?: number }[]
  expect(noRinse[4].value).toBeUndefined()
})

test('an empty range produces a single explanatory sheet', () => {
  const sheets = buildTimesheetSheets({ ...ARGS, shifts: [], records: [] })
  expect(sheets.map((s) => s.sheet)).toEqual(['No data'])
})

test('a personal workbook is one sheet, with no manufacturing days', () => {
  const sheets = buildTimesheetSheets({ ...ARGS, onlyUserId: 'u1', includeManufacturing: false })
  expect(sheets.map((s) => s.sheet)).toEqual(['Alex Moreau'])
})

test("everyone's workbook keeps the manufacturing days, as the example file does", () => {
  const sheets = buildTimesheetSheets({ ...ARGS, includeManufacturing: true })
  expect(sheets.map((s) => s.sheet)).toEqual([
    'Alex Moreau', 'Tom', 'Thu 2026-06-18 Manufacturing', 'Wed 2026-06-24 Manufacturing',
  ])
})

test('a personal workbook for someone who did not work still builds', () => {
  const sheets = buildTimesheetSheets({ ...ARGS, onlyUserId: 'nobody', includeManufacturing: false })
  expect(sheets.map((s) => s.sheet)).toEqual(['No data'])
})

test('workbook filenames follow the agreed naming', () => {
  expect(timesheetFileName('2026-07-30')).toBe('2026-07-30 TimeSheets.xlsx')
  expect(timesheetFileName('2026-07-30', 'Alex Moreau')).toBe('2026-07-30 Alex Moreau TimeSheet.xlsx')
  // names with punctuation still make a usable filename
  expect(timesheetFileName('2026-07-30', "Ridgeway O'Brien")).toBe('2026-07-30 Ridgeway OBrien TimeSheet.xlsx')
  expect(timesheetFileName('2026-07-30', '///')).toBe('2026-07-30 Employee TimeSheet.xlsx')
})

test('a note travels into the employee sheet, beside the hours and before Approval', () => {
  const sheets = buildTimesheetSheets({
    ...ARGS,
    shifts: [shift('u1', 'Alex', '2026-06-18', '10:30', '18:30', 8, 'Left early - dentist')],
  })
  const header = sheets[0].data[0] as { value: string }[]
  expect(header.map((c) => c.value)).toEqual(
    ['Date', 'Day', 'Time in', 'Time out', 'Total_hours', 'Notes', 'Approval'])

  const thu = sheets[0].data[1] as { value?: string }[]
  expect(thu[5].value).toBe('Left early - dentist')
  expect(thu[6].value).toBeUndefined()          // Approval stays blank for the accountant
})

test('a day with no note leaves a bordered blank, not the string "null"', () => {
  const sheets = buildTimesheetSheets({
    ...ARGS,
    shifts: [shift('u1', 'Alex', '2026-06-18', '10:30', '18:30', 8)],
  })
  const thu = sheets[0].data[1] as { value?: string }[]
  expect(thu[5].value).toBeUndefined()
})

test('the week total still lands in the Total_hours column, notes or not', () => {
  const sheets = buildTimesheetSheets({
    ...ARGS,
    shifts: [shift('u1', 'Alex', '2026-06-18', '10:30', '18:30', 8, 'Covered the run')],
  })
  const totalRow = sheets[0].data[8] as ({ value?: string } | null)[]
  expect(totalRow[4]?.value).toBe('Week total: 8')
  expect(totalRow[5]).toBeNull()
  expect(totalRow[6]).toBeNull()
})
