import type { ReactNode } from 'react'
import { change, formatCount, formatRatio, type Totals } from '../../lib/sales'
import { Delta } from './Delta'

function Cell({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-sm font-medium">{label}</p>
      <p className="sales-figure mt-1.5">{value}</p>
      <div className="mt-2 space-y-0.5 text-[0.8125rem] leading-snug">{children}</div>
    </div>
  )
}

/**
 * The four figures as one ruled strip. Each carries the same period one step
 * earlier; when there is no such period on record it says so rather than
 * comparing with a part-empty one.
 */
export function KpiStrip({ now, before, newCustomers }: { now: Totals; before: Totals | null; newCustomers: number | null }) {
  const none = <span className="muted">No earlier period to compare</span>
  return (
    <section aria-label="Key figures" className="sales-strip">
      <Cell label="Orders placed" value={formatCount(now.orders)}>
        <p>{before ? <Delta change={change(now.orders, before.orders)} was={formatCount(before.orders)} /> : none}</p>
      </Cell>
      <Cell label="Boxes ordered" value={formatCount(now.boxes)}>
        <p>{before ? <Delta change={change(now.boxes, before.boxes)} was={formatCount(before.boxes)} /> : none}</p>
      </Cell>
      <Cell label="Boxes per order" value={formatRatio(now.boxesPerOrder)}>
        <p>{before === null ? none
          : before.boxesPerOrder !== null && now.boxesPerOrder !== null
            ? <Delta change={change(now.boxesPerOrder, before.boxesPerOrder)} was={formatRatio(before.boxesPerOrder)} />
            // There is an earlier period; one side simply has no orders to average over.
            : <span className="muted">{before.boxesPerOrder !== null ? `No orders now; ${formatRatio(before.boxesPerOrder)} before` : now.boxesPerOrder !== null ? 'No orders before' : 'No orders in either period'}</span>}</p>
      </Cell>
      <Cell label="Active clients" value={formatCount(now.customers)}>
        <p>{before ? <Delta change={change(now.customers, before.customers)} was={formatCount(before.customers)} /> : none}</p>
        {newCustomers !== null && <p className="muted">{formatCount(newCustomers)} ordering for the first time</p>}
      </Cell>
    </section>
  )
}
