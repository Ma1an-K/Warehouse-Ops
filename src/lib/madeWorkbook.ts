// The package has no root export — the browser build is an explicit subpath, and
// unlike the node build it returns a Blob rather than writing a file, so the
// download has to be triggered here.
import writeXlsxFile from 'write-excel-file/browser'
import type { MadeGrid } from './manufacturedGrid'

/**
 * The day's product × size matrix as an xlsx Blob, laid out like the sheet the
 * warehouse already uses: a `Products` column, then one column per size.
 *
 * Empty cells are written as genuinely empty (`null`), not zero — a blank means
 * nothing was made, and a grid of zeroes is far harder to read at a glance.
 *
 * Separated from the page so the layout is testable, and so the accountant export
 * can reuse the same writer for its multi-sheet workbook.
 */
export async function buildMadeBlob(grid: MadeGrid, date: string): Promise<Blob> {
  // Every cell carries a border, including the blank ones — an empty cell needs a
  // cell OBJECT (not null) to be drawn, or the grid breaks up wherever nothing
  // was made, which is most of it.
  const border = { borderStyle: 'thin' as const, borderColor: '#c9ced6' }
  const header = [
    { ...border, value: 'Products', fontWeight: 'bold' as const },
    ...grid.sizes.map((s) => ({ ...border, value: s, fontWeight: 'bold' as const, align: 'right' as const })),
  ]
  const rows = grid.rows.map((r) => [
    { ...border, value: r.product_name, type: String },
    ...r.cells.map((c) => (c === null ? { ...border } : { ...border, value: c, type: Number, align: 'right' as const })),
  ])

  return writeXlsxFile([header, ...rows], {
    sheet: date,
    columns: [{ width: 34 }, ...grid.sizes.map(() => ({ width: 9 }))],
  }).toBlob()
}

/** Builds the workbook and hands it to the browser as `manufacturing-<date>.xlsx`. */
export async function downloadMadeWorkbook(grid: MadeGrid, date: string): Promise<void> {
  const blob = await buildMadeBlob(grid, date)
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = `manufacturing-${date}.xlsx`
    a.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
