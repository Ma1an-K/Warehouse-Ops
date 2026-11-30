import type { ReactNode } from 'react'
import { LATE_DAYS, NO_TRACKING, dayLabel, daysOut, pickedUpAt, timeLabel, type Shipment } from '../../lib/shipments'

/**
 * A Sent out pallet Order on the Out for delivery tab, laid out like the
 * Orders page's card: customer and invoice with one badge in the header, its
 * details under it, and its buttons along the bottom. The Order is archived,
 * so there are no Lines to open.
 */
export function ShipmentCard({ shipment: s, actions, now }: { shipment: Shipment; actions?: ReactNode; now?: Date }) {
  const days = daysOut(s, now)
  const late = !s.delivered_at && days >= LATE_DAYS
  const booking = [s.freight_company, s.carrier].filter(Boolean).join(' · ')
  return (
    <div className="card mb-3" aria-label={`shipment ${s.customer_name}`}>
      <div className="p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{s.customer_name}</p>
            {s.invoice_number && <p className="num text-xs muted">#{s.invoice_number}</p>}
          </div>
          <div className="shrink-0">
            {s.delivered_at
              ? <span className="badge badge-ok">Delivered {dayLabel(s.delivered_at)}</span>
              : <span aria-label="days out" data-late={late} className={`badge ${late ? 'badge-warn' : 'badge-neutral'}`}>
                  <span className="num">{days}</span> {days === 1 ? 'day' : 'days'} out
                </span>}
          </div>
        </div>
        <dl className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
          {booking && <><dt className="muted">Freight</dt><dd aria-label="freight company" className="break-words">{booking}</dd></>}
          {s.consignment && <><dt className="muted">Consignment</dt><dd aria-label="consignment" className="num break-all">{s.consignment}</dd></>}
          <dt className="muted">Picked up</dt><dd aria-label="picked up">{dayLabel(pickedUpAt(s))}</dd>
          {/* The linked Freight broker 1 consignment's latest status (0073), Complete once tracking has Delivered it. */}
          <dt className="muted">Status</dt>
          <dd aria-label="carrier status" className={s.status_name ? 'break-words' : 'muted'}>
            {s.status_name ? [s.status_name, s.status_at && timeLabel(s.status_at)].filter(Boolean).join(' · ') : NO_TRACKING}
          </dd>
        </dl>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-3 py-2">
          {actions}
        </div>
      )}
    </div>
  )
}
