import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import { formatCount, shortDate, type CustomerRow } from '../../lib/sales'
import { ClientButton } from './ClientButton'
import { toggle, type Selection } from './chartKit'

type SortKey = 'name' | 'orders' | 'boxes' | 'prevBoxes' | 'diff' | 'lastOrder'
type Sort = { key: SortKey; dir: 'asc' | 'desc' }

const FIRST_PAGE = 12

const valueOf = (r: CustomerRow, key: SortKey): number | string =>
  key === 'diff' ? r.boxes - r.prevBoxes : key === 'name' ? r.name.toLowerCase() : r[key]

/**
 * Who ordered in the range, with the same figures one period earlier. A table
 * because here the individual values are the point. Sort by any column, search
 * by name; both work from the keyboard. A row chooses its client for the
 * detail pane: the name is the button, and a click anywhere on the row does the same.
 */
export function CustomerTable({ rows, comparable, selected, onSelect }: { rows: CustomerRow[]; comparable: boolean } & Selection) {
  const [sort, setSort] = useState<Sort>({ key: 'boxes', dir: 'desc' })
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matched = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows
    const sign = sort.dir === 'asc' ? 1 : -1
    return [...matched].sort((a, b) => {
      const x = valueOf(a, sort.key), y = valueOf(b, sort.key)
      const cmp = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)
      return cmp * sign || a.name.localeCompare(b.name)
    })
  }, [rows, query, sort])

  const visible = showAll || query ? shown : shown.slice(0, FIRST_PAGE)

  const head = (key: SortKey, label: string, opts: { num?: boolean; wide?: boolean } = {}) => {
    const on = sort.key === key
    return (
      <th scope="col" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={`${opts.num ? '!text-right' : ''} ${opts.wide ? 'hidden md:table-cell' : ''}`}>
        <button type="button" className="sales-sort" aria-label={`Sort by ${label.toLowerCase()}`}
          onClick={() => setSort(on ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' })}>
          {label}
          {on && (sort.dir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
        </button>
      </th>
    )
  }

  return (
    <div>
      <label className="relative mb-3 block max-w-xs">
        <span className="sr-only">Find a client</span>
        <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 muted" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a client" className="field field-sm w-full !pl-8" />
      </label>

      <div className="overflow-x-auto">
        <table className="grid-table sales-table" aria-label="Clients in this range">
          <thead>
            <tr>
              {head('name', 'Client')}
              {head('orders', 'Orders', { num: true })}
              {head('boxes', 'Boxes', { num: true })}
              {comparable && head('prevBoxes', 'Before', { num: true, wide: true })}
              {comparable && head('diff', 'Change', { num: true })}
              {/* the last order inside the range and the filters, which is not always the client's last order */}
              {head('lastOrder', 'Last in range', { num: true, wide: true })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const diff = r.boxes - r.prevBoxes
              return (
                <tr key={r.key} data-selected={selected === r.key || undefined} className="cursor-pointer" onClick={() => onSelect(toggle(selected, r.key))}>
                  <td>
                    <span className="flex items-center gap-2">
                      <ClientButton id={r.key} name={r.name} selected={selected} onSelect={onSelect} className="min-w-0 break-words" />
                      {r.isNew && <span className="badge badge-ok shrink-0">New</span>}
                    </span>
                  </td>
                  <td className="cell-num">{formatCount(r.orders)}</td>
                  <td className="cell-num">{formatCount(r.boxes)}</td>
                  {comparable && <td className="cell-num hidden md:table-cell muted">{formatCount(r.prevBoxes)}</td>}
                  {comparable && (
                    <td className={`cell-num whitespace-nowrap ${diff > 0 ? 'sales-up' : diff < 0 ? 'sales-down' : 'muted'}`}>
                      {diff === 0 ? '0' : `${diff > 0 ? '+' : '−'}${formatCount(Math.abs(diff))}`}
                    </td>
                  )}
                  <td className="cell-num hidden whitespace-nowrap md:table-cell">{shortDate(r.lastOrder)}</td>
                </tr>
              )
            })}
            {visible.length === 0 && (
              <tr><td colSpan={6} className="muted">No client matches “{query}”.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {!query && shown.length > FIRST_PAGE && (
        <button type="button" className="btn btn-plain btn-sm mt-3" onClick={() => setShowAll((v) => !v)}>
          {showAll ? `Show the top ${FIRST_PAGE}` : `Show all ${formatCount(shown.length)} clients`}
        </button>
      )}
    </div>
  )
}
