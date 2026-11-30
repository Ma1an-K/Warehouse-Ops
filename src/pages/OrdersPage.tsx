import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useOrders, useOrderCounts, useWrapPlan, useWrapOrder, useDeleteOrder, useUnwrapOrder,
  type Order, type WrapPlan } from '../lib/orders'
import { EditOrderForm } from './EditOrderForm'
import { ConfirmDialog } from './ConfirmDialog'
import { ManufactureLineButton } from './ManufactureLineButton'
import { QuickAllocateButton } from './QuickAllocateButton'
import { CardButton, OrderCard, ProgressBadge, WrappedBadge } from './OrderCard'
import { MeasureDialog } from './freight/MeasureDialog'
import { PalletButton, PalletTags } from './freight/PalletControls'
import { RebookWarning } from './freight/RebookWarning'
import { AutoTag } from './freight/AutoBooked'
import type { SavedPallet } from '../lib/freight'
import { useStock } from '../lib/stock'
import { matchesOrder } from '../lib/orderSearch'
import { bookedTag } from '../lib/booking'

/**
 * The warehouse's page: In progress and Wrapped. Freight (quoting, booking,
 * sending out and the Freight broker 1 sync) is on the Freight page. A Booked Order
 * is still the warehouse's to look after until it leaves, so it shows here
 * under Wrapped, as Wrapped.
 */
type Tab = 'in_progress' | 'wrapped'

/** "On a pallet?" Yes measures, No wraps as No pallet. */
function PalletAskDialog({ busy, error, onYes, onNo, onCancel }: {
  busy: boolean; error: string | null; onYes: () => void; onNo: () => void; onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4" role="dialog" aria-modal="true"
      aria-label="On a pallet?" onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <div className="card w-full max-w-sm p-4 shadow-xl">
        <h2 className="mb-4 text-lg font-semibold">On a pallet?</h2>
        <div className="flex flex-col gap-2">
          <button type="button" autoFocus onClick={onYes} disabled={busy} className="btn btn-primary">Yes, on a pallet</button>
          <button type="button" onClick={onNo} disabled={busy} className="btn btn-secondary">{busy ? 'Queued…' : 'No, not on a pallet'}</button>
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
      </div>
    </div>
  )
}

/**
 * "Booked · Freight broker 1 · Carrier A" on a Booked Order, so the warehouse knows
 * who is coming to collect. None while no Freight company is known: the tag
 * never shows a guess. An auto-booking from the notes adds "auto"; its Undo
 * is on the Freight page.
 */
function BookedTag({ order }: { order: Order }) {
  const text = bookedTag(order)
  return text ? <><span className="badge badge-ok">{text}</span><AutoTag order={order} /></> : null
}

/** Wrapped and Booked Orders together, oldest first. */
function oldestFirst(...lists: (Order[] | undefined)[]): Order[] {
  return lists.flatMap((l) => l ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at))
}

// Done: the wrap plan (when it records manufacturing), then "On a pallet?",
// then the measuring form for a pallet Order. Nothing is wrapped until the end.
type Dialog =
  | { kind: 'wrap-confirm'; order: Order; plan: WrapPlan }
  | { kind: 'pallet-ask'; order: Order }
  | { kind: 'measure-wrap'; order: Order }
  | { kind: 'delete'; order: Order }
  | { kind: 'unwrap'; order: Order }
  | { kind: 'unwrap-booked'; order: Order }
  | null

const BOOKED_WARNING = 'Freight has booked this order. Moving it back un-books it in the app only; the booking with the carrier is not cancelled. Tell the Freight manager.'

export function OrdersPage() {
  const [tab, setTab] = useState<Tab>('in_progress')
  const [query, setQuery] = useState('')
  // ?order=<id> — how the dashboard hands an order over. Left in the URL so a
  // refresh, or a link passed to someone else, lands on the same open order.
  const focusedId = useSearchParams()[0].get('order')
  const [editing, setEditing] = useState<Order | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [wrapError, setWrapError] = useState<string | null>(null)
  const counts = useOrderCounts().data ?? { in_progress: 0, wrapped: 0, booked: 0 }
  const inProgress = useOrders('in_progress')
  const wrapped = useOrders('wrapped')
  const booked = useOrders('booked')
  const orders = tab === 'in_progress' ? inProgress.data : oldestFirst(wrapped.data, booked.data)
  const isLoading = tab === 'in_progress' ? inProgress.isLoading : wrapped.isLoading || booked.isLoading
  // Filtered in the browser: a tab holds tens of orders, not thousands, and the
  // list is already live-subscribed, so the search follows it without a refetch.
  const shown = (orders ?? []).filter((o) => matchesOrder(o, query))
  const wrapPlan = useWrapPlan(); const wrapOrder = useWrapOrder(); const deleteOrder = useDeleteOrder()
  const unwrapOrder = useUnwrapOrder()
  const { data: stock } = useStock()
  const stockFor = (productId: string, sizeCode: string) =>
    (stock ?? []).find((s) => s.product_id === productId && s.size_code === sizeCode)?.quantity ?? 0

  // The edit form replaces the list in place, so the browser keeps the scroll
  // position across the swap. Tapping Edit from far down a long list otherwise
  // lands you below the form, looking at nothing.
  useEffect(() => { window.scrollTo(0, 0) }, [editing])

  async function onDone(order: Order) {
    const r = await wrapPlan.mutateAsync({ orderId: order.id })
    if (!r.ok || !r.plan) return
    setWrapError(null)
    if (r.plan.already_full || !r.plan.needs_manufacture) { setDialog({ kind: 'pallet-ask', order }); return }
    setDialog({ kind: 'wrap-confirm', order, plan: r.plan })
  }

  async function wrap(order: Order, choice: { noPallet: true } | { pallets: SavedPallet[] }) {
    setWrapError(null)
    try {
      const r = await wrapOrder.mutateAsync({ orderId: order.id, ...choice })
      if (r.ok) { setDialog(null); return }
    } catch { /* said below */ }
    setWrapError("Couldn't wrap the order. Try again.")
  }

  if (editing) return <EditOrderForm order={editing} onDone={() => setEditing(null)} />

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Orders</h1>
        <input type="search" placeholder="Search by customer or invoice…" aria-label="search orders"
          value={query} onChange={(e) => setQuery(e.target.value)} className="field w-full" />
        <div className="segment" role="group" aria-label="order status">
          <button type="button" aria-pressed={tab === 'in_progress'} onClick={() => setTab('in_progress')}>
            In progress ({counts.in_progress})
          </button>
          <button type="button" aria-pressed={tab === 'wrapped'} onClick={() => setTab('wrapped')}>
            Wrapped ({counts.wrapped + counts.booked})
          </button>
        </div>
      </div>

      <div className="p-4">
      {isLoading ? <p className="muted">Loading…</p>
        : (orders ?? []).length === 0 ? <p className="muted">No orders.</p>
        : shown.length === 0 ? <p className="muted">No orders match “{query.trim()}”.</p>
        : shown.map((o) => (
          <OrderCard key={o.id} order={o} focused={o.id === focusedId}
            badge={o.status === 'in_progress' ? <ProgressBadge order={o} /> : <WrappedBadge order={o} />}
            notices={<><RebookWarning order={o} /><PalletTags order={o} before={<BookedTag order={o} />} /></>}
            actions={<>
              {o.status === 'in_progress' && <CardButton onClick={() => onDone(o)} className="btn-primary">Done</CardButton>}
              {o.status === 'in_progress' && <CardButton onClick={() => setEditing(o)} className="btn-secondary">Edit</CardButton>}
              <PalletButton order={o} correct />
              {/* A Booked Order can go back too, but only past a warning about its booking. */}
              {o.status !== 'in_progress' && (
                <CardButton onClick={() => setDialog({ kind: o.status === 'booked' ? 'unwrap-booked' : 'unwrap', order: o })} className="btn-plain">
                  Move back to in progress
                </CardButton>
              )}
              {/* Delete sits apart from the actions that move an order forward. */}
              <CardButton onClick={() => setDialog({ kind: 'delete', order: o })} className="btn-danger ml-auto">Delete</CardButton>
            </>}
            lineExtra={(l) => o.status === 'in_progress' && !l.is_empty && l.qty_allocated < l.qty_needed && (
              <span className="flex items-center gap-2">
                {/* Take what the shelf already holds before making more. */}
                <QuickAllocateButton
                  orderId={o.id} productId={l.product_id} productName={l.product_name}
                  sizeCode={l.size_code} inStock={stockFor(l.product_id, l.size_code)}
                  shortfall={l.qty_needed - l.qty_allocated}
                  customerName={o.customer_name} invoiceNumber={o.invoice_number} />
                <ManufactureLineButton
                  productId={l.product_id} productName={l.product_name} sizeCode={l.size_code}
                  shortfall={l.qty_needed - l.qty_allocated} inStock={stockFor(l.product_id, l.size_code)}
                  orderId={o.id} customerName={o.customer_name} invoiceNumber={o.invoice_number} />
              </span>
            )} />
        ))}

      {dialog?.kind === 'wrap-confirm' && (
        <ConfirmDialog title="Wrap order" confirmLabel="Confirm"
          onCancel={() => setDialog(null)}
          onConfirm={() => setDialog({ kind: 'pallet-ask', order: dialog.order })}
          body={<div>
            {dialog.plan.from_stock.length > 0 && <p>From stock: {dialog.plan.from_stock.map((f) => `${f.qty}× ${f.product_name} ${f.size}`).join(', ')}</p>}
            <p>Recorded as manufactured: {dialog.plan.to_manufacture.map((m) => `${m.qty}× ${m.product_name} ${m.size}`).join(', ')}</p>
          </div>} />
      )}
      {dialog?.kind === 'pallet-ask' && (
        <PalletAskDialog busy={wrapOrder.isPending} error={wrapError} onCancel={() => setDialog(null)}
          onYes={() => { setWrapError(null); setDialog({ kind: 'measure-wrap', order: dialog.order }) }}
          onNo={() => wrap(dialog.order, { noPallet: true })} />
      )}
      {dialog?.kind === 'measure-wrap' && (
        // A re-wrap opens with the rows the last wrap left, to check and save again.
        <MeasureDialog title="Measure pallets" customer={dialog.order.customer_name}
          initial={dialog.order.freight?.pallets ?? []} busy={wrapOrder.isPending} error={wrapError}
          onSave={(pallets) => wrap(dialog.order, { pallets })}
          onLater={() => wrap(dialog.order, { pallets: [] })}
          onCancel={() => setDialog(null)} />
      )}
      {dialog?.kind === 'unwrap' && (
        <ConfirmDialog title="Move back to in progress" body="The order returns to in progress so it can be edited. Allocated stock stays on the order." confirmLabel="Move back" busy={unwrapOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const r = await unwrapOrder.mutateAsync({ orderId: dialog.order.id })
            // Booked meanwhile, by Freight or the sync: ask before un-booking it.
            setDialog(r.ok === false && r.error_code === 'BOOKED' ? { kind: 'unwrap-booked', order: dialog.order } : null)
          }} />
      )}
      {dialog?.kind === 'unwrap-booked' && (
        <ConfirmDialog title="Move back to in progress" body={BOOKED_WARNING} confirmLabel="Move back anyway" irreversible
          busy={unwrapOrder.isPending} onCancel={() => setDialog(null)}
          onConfirm={async () => { await unwrapOrder.mutateAsync({ orderId: dialog.order.id, booked: true }); setDialog(null) }} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title="Delete order" body="Allocated boxes will be returned to stock and the order removed." confirmLabel="Delete" busy={deleteOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => { await deleteOrder.mutateAsync({ orderId: dialog.order.id }); setDialog(null) }} />
      )}
      </div>
    </div>
  )
}
