// A CSV of whatever the detail table is showing, built in the browser.

export type CsvColumn<T> = { label: string; value: (row: T) => string | number | null }

// Customer names, product names and invoice numbers are free text. A spreadsheet
// treats a cell that opens with one of these as a formula and runs it, so a name
// like "=HYPERLINK(...)" must arrive as text. A leading apostrophe is how every
// spreadsheet spells "this is text". Real numbers are left alone: a negative
// change has to stay a number the reader can sum.
const FORMULA_START = /^[=+\-@\t\r]/

const cell = (v: string | number | null): string => {
  if (v === null) return ''
  const s = typeof v === 'string' && FORMULA_START.test(v) ? `'${v}` : String(v)
  // Quotes, commas and line breaks would otherwise split one value across cells.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  return [
    columns.map((c) => cell(c.label)).join(','),
    ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(',')),
  ].join('\r\n')
}

export function downloadCsv(filename: string, csv: string): void {
  // The BOM is what makes Excel read the file as UTF-8.
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
