import { useState } from 'react'
import { useUndoAutoBook, type Order } from '../../lib/orders'
import { isAutoBooked } from '../../lib/booking'
import { CardButton } from '../OrderCard'

const UNDO_FAILED = "Couldn't undo. Try again."

/** The "auto" tag on an Order auto-booked from its notes; nothing on any other. */
export function AutoTag({ order }: { order: Order }) {
  return isAutoBooked(order) ? <span className="badge badge-neutral" title="Booked from the notes">auto</span> : null
}

/**
 * The Freight page's line on an auto-booked Order: the auto tag and Undo,
 * which puts it back to Wrapped and stops its notes ever booking it again.
 */
export function AutoBooked({ order }: { order: Order }) {
  const [error, setError] = useState<string | null>(null)
  const undo = useUndoAutoBook()
  if (!isAutoBooked(order)) return null

  async function run() {
    setError(null)
    try {
      const r = await undo.mutateAsync({ orderId: order.id })
      if (r.ok) return
    } catch { /* said below */ }
    setError(UNDO_FAILED)
  }

  return (
    <div className="-mt-1 flex flex-wrap items-center gap-2 px-3 pb-2" aria-label="auto-booked">
      <AutoTag order={order} />
      <span className="text-xs muted">Booked from the notes</span>
      <CardButton onClick={run} disabled={undo.isPending} className="btn-secondary">Undo</CardButton>
      {error && <p role="alert" className="w-full text-sm text-[var(--danger)]">{error}</p>}
    </div>
  )
}
