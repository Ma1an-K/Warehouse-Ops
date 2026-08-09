export type KhCsvRow = { made_on: string; product_name: string; quantity: number }

/** `30/07/2026` — the format the accountant's other documents use. */
const auDate = (date: string) => {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

/**
 * Quotes a CSV field when it contains a comma, quote or newline, doubling any
 * internal quotes. Product names like `Ridgeway Oven 1L` and `Glass & Mirror` are
 * exactly what breaks hand-rolled CSV, and a malformed export lands on an
 * accountant's desk rather than in a test.
 */
export function csvField(value: string | number): string {
  const s = String(value)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: KhCsvRow[]): string {
  const lines = ['Date,Product,Quantity']
  for (const r of rows) {
    lines.push([csvField(auDate(r.made_on)), csvField(r.product_name), csvField(r.quantity)].join(','))
  }
  return lines.join('\r\n')
}

export function downloadEmCsv(rows: KhCsvRow[], from: string, to: string): void {
  // A BOM so Excel opens UTF-8 names (Ridgeway , ° etc) correctly rather than as mojibake.
  const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = `kestrel-home-${from}-${to}.csv`
    a.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
