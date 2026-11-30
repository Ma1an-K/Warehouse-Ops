/**
 * How big the printed sheet's type can be and still fit on one landscape page.
 *
 * The catalogue grows, so a fixed font size would eventually spill onto a second
 * sheet — and a report split across two pages is exactly what the warehouse asked
 * us to avoid. Everything on the sheet is sized in `em`, so scaling this one
 * number scales the whole grid.
 *
 * The budget: A4 landscape is 210mm tall (Letter landscape is taller, so A4 is the
 * binding constraint), less 10mm margins top and bottom = 190mm ≈ 538pt, less the
 * 18pt the title and its gap occupy, leaves ~520pt of table — taken as 505 so a
 * rounding difference between browsers can't tip the last row onto a second page.
 *
 * The row cost is measured, not derived: line-height 1.15em plus 0.5em of padding
 * "should" be 1.65em, but borders and Chrome's rounding of each row to a whole
 * device pixel make it 1.72em at 11pt, rising to 1.80em as the type gets smaller.
 * 1.9 covers that drift and leaves room for a browser that rounds differently.
 */
export const SHEET_TABLE_PT = 505
const ROW_EM = 1.9

/** Comfortable on a short catalogue; there is no reason to print larger. */
export const SHEET_MAX_PT = 11
/** Below this the numbers stop being readable across a bench, so we let it spill instead. */
export const SHEET_MIN_PT = 5

export function sheetFontPt(productRows: number): number {
  const rows = Math.max(1, productRows) + 1 // + the header row
  const fitted = SHEET_TABLE_PT / (ROW_EM * rows)
  // Rounded down, not to nearest: rounding 7.35 up to 7.4 is how a grid that
  // just fits becomes a grid that just doesn't.
  return Math.max(SHEET_MIN_PT, Math.min(SHEET_MAX_PT, Math.floor(fitted * 10) / 10))
}

/**
 * Column widths as percentages, in the proportions the xlsx uses (34 characters
 * for the product name, 9 for each size) so paper and spreadsheet line up.
 */
export function sheetColumnWidths(sizeCount: number): string[] {
  const total = 34 + 9 * sizeCount
  return [`${(34 / total) * 100}%`, ...Array.from({ length: sizeCount }, () => `${(9 / total) * 100}%`)]
}
