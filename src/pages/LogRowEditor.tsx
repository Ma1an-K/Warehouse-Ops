import { useState } from 'react'
import { useDeleteManufacture, useEditManufacture, type AmendResult } from '../lib/manufacturing'
import type { LogRow } from '../lib/manufacturingLog'
import { ConfirmDialog } from './ConfirmDialog'

const MESSAGES: Record<string, string> = {
  BAD_QTY: 'Enter a quantity of at least 1, or delete the run.',
  NOT_FOUND: 'This run has already been removed.',
  FROM_WRAP: 'This run came from wrapping an order — move the order back and edit it there.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

/** STOCK_SHORT carries the boxes actually on hand, which is the useful half of the message. */
const stockShort = (onHand: string) =>
  `Only ${onHand} of these boxes are still in live stock — the rest are on orders. Free them from their orders first, then try again.`

/**
 * Correct one run in place: a new box count, or remove it altogether.
 *
 * The person who typed 20 for 2 is the one who notices, usually within the
 * minute, so the editor opens right on the row rather than on another page.
 * Delete goes through the confirm dialog the rest of the app uses for anything
 * that moves stock.
 */
export function LogRowEditor({ row, onClose }: { row: LogRow; onClose: () => void }) {
  const edit = useEditManufacture()
  const remove = useDeleteManufacture()
  const [qty, setQty] = useState(String(row.quantity))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const n = Number(qty)
  const valid = Number.isInteger(n) && n >= 1
  const busy = edit.isPending || remove.isPending

  function fail(r: AmendResult) {
    if (r.error_code === 'STOCK_SHORT') setError(stockShort(r.detail ?? '0'))
    else setError(MESSAGES[r.error_code ?? ''] ?? 'Could not change that run.')
  }

  async function save() {
    setError(null)
    if (n === row.quantity) { onClose(); return }
    let r: AmendResult
    try { r = await edit.mutateAsync({ record_id: row.id, qty: n }) }
    catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { fail(r); return }
    onClose()
  }

  async function confirmRemove() {
    setError(null)
    let r: AmendResult
    try { r = await remove.mutateAsync({ record_id: row.id }) }
    catch { setError('Something went wrong — try again.'); setConfirmDelete(false); return }
    if (!r.ok) { fail(r); setConfirmDelete(false); return }
    onClose()
  }

  return (
    <div className="space-y-2">
      <form className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); if (valid) void save() }}>
        <label className="text-sm">
          <span className="sr-only">boxes</span>
          <input type="number" inputMode="numeric" min={1} step={1} value={qty}
            aria-label={`boxes for ${row.product} ${row.size}`.trim()}
            onChange={(e) => setQty(e.target.value)}
            className="field field-sm w-20 text-right" autoFocus />
        </label>
        <button type="submit" disabled={!valid || busy} className="btn btn-primary btn-sm">
          {edit.isPending ? 'Queued…' : 'Save'}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost btn-sm">Cancel</button>
        <button type="button" onClick={() => { setError(null); setConfirmDelete(true) }} disabled={busy}
          className="btn btn-danger btn-sm">Delete</button>
      </form>
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete this run"
          confirmLabel="Delete"
          busy={remove.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={confirmRemove}
          body={<p>{row.quantity} × {row.product} {row.size} comes off the log and out of live stock.</p>} />
      )}
    </div>
  )
}
