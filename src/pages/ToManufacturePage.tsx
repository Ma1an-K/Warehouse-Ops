import { useState } from 'react'
import { useOrders } from '../lib/orders'
import { useStock } from '../lib/stock'
import { useRecordManufacture, type ManufactureResult } from '../lib/manufacturing'
import { toManufactureRows, type ToMakeRow } from '../lib/toManufacture'
import { ManufactureLineButton } from './ManufactureLineButton'
import { ConfirmDialog } from './ConfirmDialog'
import { useProductColours } from '../lib/productColours'
import { ChevronDown, ChevronRight } from 'lucide-react'

const STALE: Record<string, string> = {
  not_in_progress: 'was wrapped or sent out by someone else — its stock is no longer needed.',
  no_line: 'no longer includes this product.',
  already_full: 'has already been filled by someone else.',
  qty_changed: 'now needs more than this batch can cover.',
}

function errorMessage(r: ManufactureResult): string {
  if (r.error_code === 'STALE_PLAN') {
    const who = r.customer_name
      ? (r.invoice_number ? `${r.customer_name} (${r.invoice_number})` : r.customer_name)
      : 'That order'
    return `${who} ${STALE[r.reason ?? ''] ?? 'is no longer available.'} The list has been refreshed; please try again.`
  }
  return 'Could not record that run — try again.'
}

/**
 * Drums are filled one at a time; smaller sizes are filled and then boxed. Two
 * different jobs, so the list splits along that line rather than by size for its
 * own sake.
 */
const DRUM_SIZES = ['10L', '20L']
type Kind = 'all' | 'drums' | 'bottles'

export function ToManufacturePage() {
  const { data: orders, isLoading } = useOrders('in_progress')
  const { data: stock } = useStock()
  const record = useRecordManufacture()
  const colourOf = useProductColours()
  const [open, setOpen] = useState<string | null>(null)
  const [quick, setQuick] = useState<ToMakeRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<Kind>('all')

  const all = toManufactureRows(orders ?? [], stock ?? [])
  const drums = all.filter((r) => DRUM_SIZES.includes(r.size_code))
  const bottles = all.filter((r) => !DRUM_SIZES.includes(r.size_code))
  const rows = kind === 'drums' ? drums : kind === 'bottles' ? bottles : all

  async function runQuick(row: ToMakeRow) {
    setError(null)
    let r: ManufactureResult
    try {
      // Send every waiting order; record_manufacture's whole-order-fill rule
      // decides which ones fit in the batch.
      r = await record.mutateAsync({
        product_id: row.product_id, size_code: row.size_code, qty: row.make,
        order_ids: row.orders.map((o) => o.order_id),
      })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(errorMessage(r)); return }
    setQuick(null)
  }

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">To manufacture</h1>
        <div className="segment" role="group" aria-label="container type">
          <button type="button" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
            All ({all.length})
          </button>
          <button type="button" aria-pressed={kind === 'drums'} onClick={() => setKind('drums')}>
            Drums ({drums.length})
          </button>
          <button type="button" aria-pressed={kind === 'bottles'} onClick={() => setKind('bottles')}>
            Bottles ({bottles.length})
          </button>
        </div>
      </div>

      <div className="space-y-4 p-4">
      {isLoading ? <p className="muted">Loading…</p>
        : rows.length === 0 ? (
          <p className="muted">
            {all.length === 0
              ? 'Nothing needs manufacturing.'
              : kind === 'drums' ? 'No drums to fill — everything outstanding is bottles.'
              : 'No bottles to fill — everything outstanding is drums.'}
          </p>
        )
        : (
          <ul className="space-y-2">
            {rows.map((r) => {
              const key = `${r.product_id}:${r.size_code}`
              const expanded = open === key
              return (
                <li key={key} className="card overflow-hidden">
                  <button type="button" aria-label={`expand ${r.product_name} ${r.size_code}`}
                    aria-expanded={expanded} onClick={() => setOpen(expanded ? null : key)}
                    className="flex w-full items-center gap-3 p-3 text-left">
                    <span className="swatch self-stretch" aria-hidden="true"
                      style={colourOf(r.product_id) ? { background: colourOf(r.product_id)! } : undefined} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.product_name} · {r.size_code}</span>
                      <span className="block text-xs muted">
                        {r.outstanding} outstanding · {r.in_stock} in stock
                        {' · '}{r.orders.length} {r.orders.length === 1 ? 'order' : 'orders'} waiting
                      </span>
                    </span>
                    <span className="badge badge-ok num shrink-0">make {r.make}</span>
                    <span aria-hidden="true" className="muted">
                      {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {expanded && (
                    <div className="border-t border-[var(--line)] p-3">
                      <p className="section-label mb-2">Waiting on this — oldest first</p>
                      <ul className="space-y-2">
                        {r.orders.map((o) => (
                          <li key={o.order_id} className="row-item">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{o.customer_name}</span>
                              {o.invoice_number && <span className="num block text-xs muted">#{o.invoice_number}</span>}
                            </span>
                            <span className="num shrink-0 text-sm text-[var(--warn)]">needs {o.short}</span>
                            <ManufactureLineButton
                              productId={r.product_id} productName={r.product_name} sizeCode={r.size_code}
                              shortfall={o.short} inStock={r.in_stock}
                              orderId={o.order_id} customerName={o.customer_name} invoiceNumber={o.invoice_number} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="border-t border-[var(--line)] px-3 py-2">
                    <button type="button" onClick={() => { setError(null); setQuick(r) }}
                      className="btn btn-primary btn-sm w-full">
                      Quick manufacture {r.make}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

      {quick && (
        <ConfirmDialog
          title="Quick manufacture"
          confirmLabel="Manufacture"
          busy={record.isPending}
          onCancel={() => setQuick(null)}
          onConfirm={() => runQuick(quick)}
          body={
            <div className="space-y-2">
              <p>Manufacture <strong>{quick.make} × {quick.product_name} {quick.size_code}</strong> and allocate it to the
                waiting orders, oldest first.</p>
              <p className="muted">
                Orders are filled completely or not at all. Anything left over goes to live stock — together with the
                {' '}{quick.in_stock} already there, that covers whatever this batch cannot fill.
              </p>
              {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
            </div>
          } />
      )}
      </div>
    </div>
  )
}
