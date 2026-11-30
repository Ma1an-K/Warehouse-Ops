import { SHEET_MAX_PT, SHEET_MIN_PT, SHEET_TABLE_PT, sheetColumnWidths, sheetFontPt } from './madeSheetLayout'

// The one property that matters: whatever the catalogue does, the grid still fits
// the page — a report that breaks across two sheets is the thing being avoided.
const fits = (pt: number, rows: number) => pt * 1.9 * (rows + 1) <= SHEET_TABLE_PT

test('the type shrinks as the catalogue grows so the grid stays on one page', () => {
  for (const rows of [1, 5, 12, 26, 40, 60, 90]) {
    const pt = sheetFontPt(rows)
    if (pt > SHEET_MIN_PT) expect(fits(pt, rows), `${rows} rows at ${pt}pt`).toBe(true)
  }
})

test('a short catalogue prints at a comfortable size rather than filling the page', () => {
  expect(sheetFontPt(3)).toBe(SHEET_MAX_PT)
  expect(sheetFontPt(20)).toBe(SHEET_MAX_PT)   // still fits at full size
  expect(sheetFontPt(30)).toBeLessThan(SHEET_MAX_PT)
})

test('past the point of legibility it stops shrinking and lets the sheet spill', () => {
  expect(sheetFontPt(500)).toBe(SHEET_MIN_PT)
})

test('an empty catalogue still gives a usable size', () => {
  expect(sheetFontPt(0)).toBe(SHEET_MAX_PT)
})

test('columns keep the xlsx proportions: 34 for the name, 9 per size', () => {
  const w = sheetColumnWidths(6)
  expect(w).toHaveLength(7)
  expect(parseFloat(w[0])).toBeCloseTo((34 / 88) * 100, 5)
  expect(parseFloat(w[1])).toBeCloseTo((9 / 88) * 100, 5)
  expect(w.reduce((sum, s) => sum + parseFloat(s), 0)).toBeCloseTo(100, 5)
})
