import { useMemo } from 'react'
import { countNoun, formatCount, shortDate, type Range, type SalesOrder, type SalesStatus } from '../../lib/sales'
import { orderRows, STATUS_WORDS, type OrderRow } from '../../lib/salesClients'
import { ClientButton } from './ClientButton'
import { DataTable, type Column } from './DataTable'
import { Panel } from './Panel'
import type { Selection } from './chartKit'

const BADGE: Record<SalesStatus, string> = { sent: 'badge-neutral', in_progress: 'badge-warn', wrapped: 'badge-ok', booked: 'badge-ok' }

/**
 * The rows behind every figure above: one per order in the range. With a client
 * chosen it lists that client's orders only, says so, and offers the rest back.
 */
export function OrdersSection({ current, names, range, scope, selected, onSelect }: {
  current: SalesOrder[]; names: Map<string, string>; range: Range; scope: string
} & Selection) {
  const all = useMemo(() => orderRows(current, names), [current, names])
  const rows = useMemo(() => (selected ? all.filter((r) => r.key === selected) : all), [all, selected])
  const chosenName = selected ? names.get(selected) ?? selected : null

  const columns: Column<OrderRow>[] = [
    { key: 'date', label: 'Placed', sort: (r) => r.placed_on, csv: (r) => r.placed_on, cell: (r) => <span className="whitespace-nowrap">{shortDate(r.placed_on)}</span> },
    {
      key: 'client', label: 'Client', grow: true, sort: (r) => r.client.toLowerCase(), csv: (r) => r.client,
      // On a phone the Status column has no room, so the status rides under the name.
      cell: (r) => (
        <>
          <ClientButton id={r.key} name={r.client} selected={selected} onSelect={onSelect} className="sales-clip" />
          <span className="block text-xs font-normal muted sm:hidden">{STATUS_WORDS[r.status]}</span>
        </>
      ),
    },
    { key: 'invoice', label: 'Invoice', wideOnly: true, sort: (r) => r.invoice ?? '', csv: (r) => r.invoice, cell: (r) => <span className="tabular-nums">{r.invoice ?? '–'}</span> },
    {
      key: 'status', label: 'Status', wideOnly: true, sort: (r) => STATUS_WORDS[r.status], csv: (r) => STATUS_WORDS[r.status],
      cell: (r) => <span className={`badge ${BADGE[r.status]} whitespace-nowrap`}>{STATUS_WORDS[r.status]}</span>,
    },
    { key: 'lines', label: 'Lines', numeric: true, wideOnly: true, sort: (r) => r.lines, csv: (r) => r.lines, cell: (r) => formatCount(r.lines) },
    { key: 'boxes', label: 'Boxes', numeric: true, sort: (r) => r.boxes, csv: (r) => r.boxes, cell: (r) => formatCount(r.boxes) },
    { key: 'empties', label: 'Empties', numeric: true, wideOnly: true, sort: (r) => r.empties, csv: (r) => r.empties, cell: (r) => (r.empties > 0 ? formatCount(r.empties) : <span className="muted">–</span>) },
  ]

  const title = chosenName
    ? `${countNoun(rows.length, 'order')} from ${chosenName} in this range${scope}`
    : `${countNoun(rows.length, 'order')} placed in this range${scope}`

  return (
    <section id="sales-orders" aria-labelledby="sales-orders-title" className="sales-section sales-anchor">
      <h2 id="sales-orders-title" className="sales-section-title">Orders</h2>
      <p className="mt-1 max-w-[70ch] text-sm muted">Every order behind the figures on this page. Empties are empty bottles on the order, counted apart from boxes.</p>
      <div className="mt-4">
        <Panel label="Order list" name="All orders in this period" title={title}
          about={chosenName
            ? `Showing ${formatCount(rows.length)} of ${countNoun(all.length, 'order')}: only this client’s. The download holds what the table shows.`
            : 'Search, sort by any heading, and download exactly what the table shows.'}
          aside={chosenName
            ? <button type="button" className="btn btn-plain btn-sm shrink-0" onClick={() => onSelect(null)}>Show every client’s orders</button>
            : undefined}>
          <DataTable label="Orders in this range" rows={rows} columns={columns} rowKey={(r) => r.id}
            searchText={(r) => `${r.client} ${r.invoice ?? ''}`} searchLabel="Find a client or invoice"
            initialSort={{ key: 'date', dir: 'desc' }} csvName={`sales-orders_${range.from}_${range.to}.csv`} />
        </Panel>
      </div>
    </section>
  )
}
