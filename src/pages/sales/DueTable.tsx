import { useState } from 'react'
import { formatCount, shortDate, longDate } from '../../lib/sales'
import type { DueRow } from '../../lib/salesClients'
import { ClientButton } from './ClientButton'
import type { Selection } from './chartKit'

const FIRST_PAGE = 10

/**
 * Who to ring: clients whose silence has outlasted their own habit. A table
 * because each row is acted on by itself. Furthest past its usual gap first.
 */
export function DueTable({ rows, selected, onSelect }: { rows: DueRow[] } & Selection) {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? rows : rows.slice(0, FIRST_PAGE)
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="grid-table sales-table" aria-label="Clients due a reorder">
          <thead>
            <tr>
              <th scope="col">Client</th>
              <th scope="col" className="!text-right">Usual gap</th>
              <th scope="col" className="!text-right">Since last order</th>
              <th scope="col" className="hidden !text-right sm:table-cell">Last order</th>
              <th scope="col" className="hidden !text-right sm:table-cell">Usual boxes per order</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.key} data-selected={selected === r.key || undefined}>
                <td className="sales-grow">
                  <ClientButton id={r.key} name={r.name} selected={selected} onSelect={onSelect} className="sales-clip" />
                  <span className="block text-xs muted sm:hidden">last {shortDate(r.last)}</span>
                </td>
                <td className="cell-num whitespace-nowrap">{formatCount(r.usualGap)} days</td>
                <td className="cell-num whitespace-nowrap">
                  {formatCount(r.daysSince)} days
                  <span className="block text-xs muted">{r.ratio >= 10 ? formatCount(r.ratio) : r.ratio.toFixed(1)} times usual</span>
                </td>
                <td className="cell-num hidden whitespace-nowrap sm:table-cell">{longDate(r.last)}</td>
                <td className="cell-num hidden sm:table-cell">{formatCount(r.usualBoxes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST_PAGE && (
        <button type="button" className="btn btn-plain btn-sm mt-3" onClick={() => setShowAll((v) => !v)}>
          {showAll ? `Show the first ${FIRST_PAGE}` : `Show all ${formatCount(rows.length)} overdue clients`}
        </button>
      )}
    </div>
  )
}
