import { Link } from 'react-router-dom'
import { Beaker, Camera, CheckCircle2, ClipboardList, Clock, Factory, PackageCheck, Truck } from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import { useOrders, useOrderCounts } from '../lib/orders'
import { useStock } from '../lib/stock'
import { toManufactureRows } from '../lib/toManufacture'
import { useManufacturedOn } from '../lib/manufacturing'
import { melbourneToday } from '../lib/payweek'
import { qtyClass } from '../lib/allocation'
import { SectionCard, Empty } from '../app/SectionCard'
import { useProductColours } from '../lib/productColours'

export function DashboardPage() {
  const { user, role } = useAuth()
  const isAdmin = role === 'admin' || role === 'owner'
  const today = melbourneToday()

  const { data: orders } = useOrders('in_progress')
  const { data: stock } = useStock()
  const counts = useOrderCounts().data ?? { in_progress: 0, wrapped: 0, booked: 0 }
  const { data: madeToday } = useManufacturedOn(today)
  const colourOf = useProductColours()

  // The same function the To manufacture page uses, so the two can never disagree.
  const toMake = toManufactureRows(orders ?? [], stock ?? [])
  const waiting = [...(orders ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const madeTotal = (madeToday ?? []).reduce((sum, r) => sum + r.quantity, 0)

  return (
    <div className="pb-8">
      <div className="page-head">
        <h1 className="page-title">Hello{user?.name ? `, ${user.name}` : ''}</h1>
        <p className="text-sm muted">Everything waiting on the floor today.</p>
      </div>

      <div className="space-y-3 p-4">
        <SectionCard title="Products to manufacture" description="Short across every open order"
          icon={Beaker} tone={toMake.length > 0 ? 'accent' : 'neutral'} count={toMake.length}
          to={<Link to="/to-manufacture" className="text-[var(--accent-ink)]">Open manufacturing list →</Link>}>
          {toMake.length === 0
            ? <Empty icon={CheckCircle2} title="All caught up" hint="Nothing is short of stock." />
            : (
              <ul className="space-y-2">
                {toMake.slice(0, 6).map((r) => (
                  <li key={`${r.product_id}:${r.size_code}`} className="row-item">
                    <span className="swatch self-stretch" aria-hidden="true"
                      style={colourOf(r.product_id) ? { background: colourOf(r.product_id)! } : undefined} />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {r.product_name} <span className="muted">· {r.size_code}</span>
                    </span>
                    <span className="badge badge-ok num">make {r.make}</span>
                  </li>
                ))}
                {toMake.length > 6 && <li className="px-1 text-xs muted">+ {toMake.length - 6} more</li>}
              </ul>
            )}
        </SectionCard>

        <div className="grid grid-cols-2 gap-3">
          <Link to="/upload" className="choice choice-primary"><Camera />Scan an order</Link>
          <Link to="/manufacturing" className="choice"><Factory />Record manufacturing</Link>
        </div>

        <SectionCard title="Orders in progress" description="Awaiting wrapping"
          icon={Clock} tone={counts.in_progress > 0 ? 'warn' : 'neutral'} count={counts.in_progress}
          to={<Link to="/orders" className="text-[var(--accent-ink)]">Open orders →</Link>}>
          {waiting.length === 0
            ? <Empty icon={CheckCircle2} title="No orders in progress" hint="Everything has been wrapped." />
            : (
              <ul className="space-y-2">
                {waiting.slice(0, 5).map((o) => {
                  const done = o.lines.filter((l) => l.qty_allocated >= l.qty_needed).length
                  return (
                    <li key={o.id}>
                      {/* The dashboard says which orders are waiting; the answer to
                          "what's left on this one" lives on the Orders page, so the
                          row goes there and opens the order rather than being a
                          dead end you have to navigate to by hand. */}
                      <Link to={`/orders?order=${o.id}`} className="row-item hover:border-[var(--accent-line)]">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{o.customer_name}</span>
                          {o.invoice_number && <span className="num block text-xs muted">#{o.invoice_number}</span>}
                        </span>
                        <span className={`num text-sm font-semibold ${qtyClass(done, o.lines.length)}`}>
                          {done}/{o.lines.length}
                        </span>
                      </Link>
                    </li>
                  )
                })}
                {waiting.length > 5 && <li className="px-1 text-xs muted">+ {waiting.length - 5} more</li>}
              </ul>
            )}
        </SectionCard>

        <SectionCard title="Wrapped" description="Freight to book" icon={PackageCheck}
          tone="neutral" count={counts.wrapped}
          to={<Link to="/freight" className="text-[var(--accent-ink)]">Open freight →</Link>}>
          <p className="text-sm muted">
            {counts.wrapped === 0 ? 'Nothing is waiting on freight.' : 'Wrapped and waiting for freight to be booked.'}
          </p>
        </SectionCard>

        <SectionCard title="Booked" description="Ready to send out" icon={Truck}
          tone="neutral" count={counts.booked}
          to={<Link to="/freight" className="text-[var(--accent-ink)]">Open freight →</Link>}>
          <p className="text-sm muted">
            {counts.booked === 0 ? 'Nothing is waiting to go out.' : 'Booked and waiting on the truck.'}
          </p>
        </SectionCard>

        {/* Everyone sees the day's total; only admins can open the breakdown. */}
        <SectionCard title="Made today" description="Across all products and sizes" icon={ClipboardList}
          tone="neutral" count={madeTotal} defaultOpen={false}
          to={isAdmin ? <Link to="/reports" className="text-[var(--accent-ink)]">Open reports →</Link> : undefined}>
          <p className="text-sm muted">
            {madeTotal === 0 ? 'Nothing manufactured yet today.' : `${madeTotal} boxes recorded today.`}
          </p>
        </SectionCard>
      </div>
    </div>
  )
}
