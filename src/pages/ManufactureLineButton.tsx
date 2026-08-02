import { useState } from 'react'
import { useRecordManufacture, type ManufactureResult } from '../lib/manufacturing'
import { ConfirmDialog } from './ConfirmDialog'

const STALE: Record<string, string> = {
  not_in_progress: 'was wrapped or sent out by someone else — its stock is no longer needed.',
  no_line: 'no longer includes this product.',
  already_full: 'has already been filled by someone else.',
  qty_changed: 'now needs more than this batch can cover.',
}

const MESSAGES: Record<string, string> = {
  BAD_QTY: 'Enter a quantity of at least 1.',
  BAD_PRODUCT: "That product isn't available in that size any more.",
  DUP_ORDER: 'The same order was selected twice. Please try again.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

function label(r: ManufactureResult): string {
  if (!r.customer_name) return 'That order'
  return r.invoice_number ? `${r.customer_name} (${r.invoice_number})` : r.customer_name
}

function errorMessage(r: ManufactureResult): string {
  if (r.error_code === 'STALE_PLAN') {
    const tail = STALE[r.reason ?? ''] ?? 'is no longer available.'
    return `${label(r)} ${tail} The list has been refreshed; please try again.`
  }
  return MESSAGES[r.error_code ?? ''] ?? 'Could not record that run — try again.'
}

/**
 * Manufactures exactly one order line's shortfall and allocates all of it to
 * that order. The full shortfall is made even when live stock could cover part
 * of it — that is what the button says it does, and it guarantees the line ends
 * complete. When stock exists the confirm points it out so the worker can wrap
 * instead.
 */
export function ManufactureLineButton({
  productId, productName, sizeCode, shortfall, inStock, orderId, customerName, invoiceNumber,
}: {
  productId: string; productName: string; sizeCode: string
  shortfall: number; inStock: number
  orderId: string; customerName: string; invoiceNumber: string | null
}) {
  const record = useRecordManufacture()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (shortfall <= 0) return null

  const who = invoiceNumber ? `${customerName} (${invoiceNumber})` : customerName

  async function confirm() {
    setError(null)
    let r: ManufactureResult
    try {
      r = await record.mutateAsync({ product_id: productId, size_code: sizeCode, qty: shortfall, order_ids: [orderId] })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(errorMessage(r)); return }
    setOpen(false)
  }

  return (
    <>
      {/* The amount belongs in the confirm, where there is room to say what it
          means. On the row it would just crowd the line. */}
      <button type="button" onClick={() => { setError(null); setOpen(true) }}
        aria-label={`manufacture ${shortfall}`}
        className="btn btn-plain btn-sm">Manufacture</button>

      {open && (
        <ConfirmDialog
          title="Manufacture for this order"
          confirmLabel="Manufacture"
          busy={record.isPending}
          onCancel={() => setOpen(false)}
          onConfirm={confirm}
          body={
            <div className="space-y-2">
              <p>Manufacture <strong>{shortfall} × {productName} {sizeCode}</strong> and allocate all {shortfall} to {who}?</p>
              {inStock > 0 && (
                <p className="text-[var(--warn)]">
                  {inStock} already in live stock — wrapping this order would use those instead.
                </p>
              )}
              {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
            </div>
          } />
      )}
    </>
  )
}
