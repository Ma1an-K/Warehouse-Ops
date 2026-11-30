import { useState } from 'react'
import { useClearRebookWarning, type Order } from '../../lib/orders'
import { rebookTag } from '../../lib/booking'
import { CardButton } from '../OrderCard'

const CLEAR_FAILED = "Couldn't save. Try again."

/**
 * The red Rebook warning on an Order moved back to in progress after it was
 * Booked: "Was booked with Freight broker 1 · Carrier A, cancel and rebook". It stays
 * through re-wrapping until it is cleared. `clearable` adds the Freight
 * manager's I've cancelled it and Ignore; booking the Order again clears it
 * by itself.
 */
export function RebookWarning({ order, clearable = false }: { order: Order; clearable?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const clear = useClearRebookWarning()
  const text = rebookTag(order)
  if (!text) return null

  async function run(how: 'cancelled' | 'ignored') {
    setError(null)
    try {
      const r = await clear.mutateAsync({ orderId: order.id, how })
      if (r.ok) return
    } catch { /* said below */ }
    setError(CLEAR_FAILED)
  }

  return (
    <div className="-mt-1 flex flex-wrap items-center gap-2 px-3 pb-2" aria-label="rebook warning">
      <span className="badge badge-danger rounded-lg normal-case">{text}</span>
      {clearable && <>
        <CardButton onClick={() => run('cancelled')} disabled={clear.isPending} className="btn-secondary">I've cancelled it</CardButton>
        <CardButton onClick={() => run('ignored')} disabled={clear.isPending} className="btn-plain">Ignore</CardButton>
      </>}
      {error && <p role="alert" className="w-full text-sm text-[var(--danger)]">{error}</p>}
    </div>
  )
}
