import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PackageCheck, X } from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import { useTableUpdates } from '../lib/realtime'
import { useMyWrappedAlerts, useWrapTimes, wrapMoment, type OrderRow } from '../lib/wrappedAlerts'

type Alert = { key: string; orderId: string; customer: string; invoice: string | null }

/** Long enough to look up from a pallet and read it; the Freight count stays after it goes. */
const SHOW_FOR_MS = 20_000
/** Older ones drop off rather than covering the page. */
const MAX_SHOWN = 3

/**
 * The Wrapped alert: a notice on whatever page, when someone else wraps an
 * Order, for a person whose switch is on (0075). Mounted once, in the Shell.
 *
 * Realtime sends the new orders row only, never the old one (RLS strips it),
 * so "this Order has just been wrapped" is told by its wrap time: an Order
 * Wrapped with a wrap time this screen hasn't seen. Measurements, No pallet and
 * notes leave the wrap time alone, and so does moving a Booked Order back to
 * Wrapped, so none of those is announced. Wrap times start from the Orders
 * already Wrapped or Booked when the app opened. An Order Booked in the same
 * moment it was wrapped (auto-book, 0072) is remembered but not announced:
 * it's Booked, there is nothing waiting, and Undo then is not a new wrap.
 */
export function WrappedAlerts() {
  const { user } = useAuth()
  const on = useMyWrappedAlerts(user?.id)
  const { data: start } = useWrapTimes()
  const [alerts, setAlerts] = useState<Alert[]>([])

  const seen = useRef<Map<string, number> | null>(null)
  useEffect(() => {
    if (seen.current || !start) return
    seen.current = new Map(start.flatMap((o) => {
      const at = wrapMoment(o.wrapped_at)
      return at === null ? [] : [[o.id, at] as const]
    }))
  }, [start])

  useTableUpdates<OrderRow>('wrapped-alerts', 'orders', (row) => {
    const known = seen.current
    const at = wrapMoment(row.wrapped_at)
    if (!known || at === null || (row.status !== 'wrapped' && row.status !== 'booked')) return
    if (known.get(row.id) === at) return
    known.set(row.id, at)
    if (row.status !== 'wrapped' || !on || row.wrapped_by === user?.id) return
    setAlerts((list) => [
      { key: `${row.id}-${at}`, orderId: row.id, customer: row.customer_name, invoice: row.invoice_number },
      ...list,
    ].slice(0, MAX_SHOWN))
  })

  const dismiss = (key: string) => setAlerts((list) => list.filter((a) => a.key !== key))

  if (alerts.length === 0) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] flex flex-col items-center gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] lg:items-end">
      {alerts.map((a) => <Notice key={a.key} alert={a} onDismiss={() => dismiss(a.key)} />)}
    </div>
  )
}

function Notice({ alert, onDismiss }: { alert: Alert; onDismiss: () => void }) {
  const done = useRef(onDismiss)
  useEffect(() => { done.current = onDismiss })
  useEffect(() => {
    const t = setTimeout(() => done.current(), SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [])

  return (
    <div role="status" className="card pointer-events-auto flex w-full max-w-sm items-stretch shadow-[var(--shadow)]">
      <Link to={`/freight?order=${alert.orderId}`} onClick={onDismiss}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-l-[10px] p-3 hover:bg-[var(--accent-soft)]">
        <PackageCheck size={20} aria-hidden="true" className="shrink-0 text-[var(--accent-ink)]" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wide text-[var(--accent-ink)]">Wrapped</span>
          <span className="block truncate font-medium">{alert.customer}</span>
          <span className="block text-sm muted">{alert.invoice ? `Invoice ${alert.invoice}` : 'No invoice number'}</span>
        </span>
      </Link>
      <button type="button" onClick={onDismiss} aria-label={`Dismiss alert for ${alert.customer}`}
        className="flex w-11 shrink-0 items-center justify-center rounded-r-[10px] text-[var(--muted)] hover:bg-[var(--raised)]">
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
