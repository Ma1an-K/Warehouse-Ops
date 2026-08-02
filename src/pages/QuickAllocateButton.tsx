import { useState } from 'react'
import { useAllocateFromStock, type AllocateResult } from '../lib/orders'
import { ConfirmDialog } from './ConfirmDialog'

const MESSAGES: Record<string, string> = {
  NO_STOCK: 'Nothing left in live stock for this product.',
  ALREADY_FULL: 'This line is already fully allocated.',
  BAD_STATE: 'This order was wrapped or sent out by someone else.',
  NOT_FOUND: 'This order no longer exists.',
  NO_LINE: 'This order no longer includes that product.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

/**
 * Moves live stock onto one order line.
 *
 * The confirm states the amount, but the client never sends one: the database
 * reads the line under lock and takes min(shortfall, on hand). A card seconds
 * out of date can therefore only ever ask for less than it thought, never take
 * boxes another worker has already claimed.
 */
export function QuickAllocateButton({
  orderId, productId, productName, sizeCode, inStock, shortfall, customerName, invoiceNumber,
}: {
  orderId: string; productId: string; productName: string; sizeCode: string
  inStock: number; shortfall: number
  customerName: string; invoiceNumber: string | null
}) {
  const allocate = useAllocateFromStock()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (shortfall <= 0 || inStock <= 0) return null

  const qty = Math.min(shortfall, inStock)
  const who = invoiceNumber ? `${customerName} (${invoiceNumber})` : customerName

  async function confirm() {
    setError(null)
    let r: AllocateResult
    try {
      r = await allocate.mutateAsync({ orderId, product_id: productId, size_code: sizeCode })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(MESSAGES[r.error_code ?? ''] ?? 'Could not allocate that.'); return }
    setOpen(false)
  }

  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true) }}
        aria-label={`allocate from stock ${qty}`}
        className="btn btn-secondary btn-sm">Allocate</button>

      {open && (
        <ConfirmDialog
          title="Allocate from live stock"
          confirmLabel="Allocate"
          busy={allocate.isPending}
          onCancel={() => setOpen(false)}
          onConfirm={confirm}
          body={
            <div className="space-y-2">
              <p>
                Move <strong>{qty} × {productName} {sizeCode}</strong> from live stock to {who}?
              </p>
              <p className="muted">
                {qty < shortfall
                  ? `That is everything on the shelf. The line still needs ${shortfall - qty} after this.`
                  : 'That completes the line.'}
              </p>
              {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
            </div>
          } />
      )}
    </>
  )
}
