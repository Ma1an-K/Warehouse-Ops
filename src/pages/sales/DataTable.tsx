import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Download, SearchX } from 'lucide-react'
import { Empty } from '../../app/SectionCard'
import { formatCount } from '../../lib/sales'
import { downloadCsv, toCsv } from '../../lib/salesCsv'

export type Column<T> = {
  key: string
  label: string
  /** Right-aligned, in the figures face. */
  numeric?: boolean
  /** Dropped on a phone, where four columns is all a row can hold. */
  wideOnly?: boolean
  /** Takes whatever width the other columns leave, and truncates rather than widening the table. */
  grow?: boolean
  cell: (row: T) => ReactNode
  /** The value sorted on. */
  sort: (row: T) => string | number
  /** The value written to the CSV. */
  csv: (row: T) => string | number | null
}

type Sort = { key: string; dir: 'asc' | 'desc' }

const PAGE = 10

/**
 * The detail table, from variant B: search, sortable headings, pages of ten and
 * a CSV of exactly what the search and sort have left. Headings are real
 * buttons, so the whole table works from a keyboard.
 */
export function DataTable<T>({ label, rows, columns, rowKey, searchText, searchLabel, initialSort, csvName, selectedKey }: {
  /** Names the table for assistive tech. */
  label: string
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  /** The text a search is matched against. */
  searchText: (row: T) => string
  searchLabel: string
  initialSort: Sort
  csvName: string
  /** Rows to outline as belonging to the chosen client. */
  selectedKey?: (row: T) => boolean
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>(initialSort)
  const [wanted, setWanted] = useState(0)

  const q = query.trim().toLowerCase()
  const found = q ? rows.filter((r) => searchText(r).toLowerCase().includes(q)) : rows
  const column = columns.find((c) => c.key === sort.key) ?? columns[0]
  const sorted = [...found].sort((a, b) => {
    const x = column.sort(a), y = column.sort(b)
    // Runs of digits compare as numbers: invoice 9329 comes after 00009328 and after 123, not between them.
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
    return sort.dir === 'asc' ? order : -order
  })

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE))
  // Clamped rather than reset in an effect: a filter upstream can shrink the list
  // under the reader, and the page they asked for may no longer exist.
  const page = Math.min(wanted, pages - 1)
  const shown = sorted.slice(page * PAGE, page * PAGE + PAGE)

  const sortBy = (c: Column<T>) => {
    setSort((s) => (s.key === c.key
      ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      // Figures open biggest first, names A to Z.
      : { key: c.key, dir: c.numeric ? 'desc' : 'asc' }))
    setWanted(0)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" className="field field-sm min-w-0 max-w-xs flex-1 basis-40" aria-label={searchLabel}
          placeholder={searchLabel} value={query}
          onChange={(e) => { setQuery(e.target.value); setWanted(0) }} />
        <button type="button" className="btn btn-plain btn-sm ml-auto" disabled={sorted.length === 0}
          onClick={() => downloadCsv(csvName, toCsv(sorted, columns.map((c) => ({ label: c.label, value: c.csv }))))}>
          <Download size={15} aria-hidden="true" /> Download CSV
        </button>
      </div>

      {sorted.length === 0
        ? <Empty icon={SearchX} title={q ? `Nothing matches “${query.trim()}”` : 'Nothing to list'}
            hint={q ? 'Check the spelling, or clear the search.' : 'No orders fit the range and filters.'} />
        : (
          <div className="overflow-x-auto">
            <table className="grid-table sales-table" aria-label={label}>
              <thead>
                <tr>
                  {columns.map((c) => {
                    const active = sort.key === c.key
                    return (
                      <th key={c.key} scope="col"
                        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        className={`${c.numeric ? '!text-right' : ''} ${c.wideOnly ? 'hidden sm:table-cell' : ''}`}>
                        <button type="button" onClick={() => sortBy(c)} className="sales-sort" aria-label={`Sort by ${c.label.toLowerCase()}`}>
                          {c.label}
                          {active && (sort.dir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={rowKey(r)} data-selected={selectedKey?.(r) || undefined}>
                    {columns.map((c) => (
                      <td key={c.key} className={`${c.numeric ? 'cell-num' : ''} ${c.grow ? 'sales-grow' : ''} ${c.wideOnly ? 'hidden sm:table-cell' : ''}`}>
                        {c.cell(r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {sorted.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <p className="muted" role="status">
            <span className="tabular-nums">{formatCount(page * PAGE + 1)}–{formatCount(page * PAGE + shown.length)}</span> of{' '}
            <span className="tabular-nums">{formatCount(sorted.length)}</span>
          </p>
          {pages > 1 && (
            <div className="flex gap-2">
              <button type="button" className="btn btn-plain btn-sm" disabled={page === 0}
                onClick={() => setWanted(page - 1)}>Previous</button>
              <button type="button" className="btn btn-plain btn-sm" disabled={page >= pages - 1}
                onClick={() => setWanted(page + 1)}>Next</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
