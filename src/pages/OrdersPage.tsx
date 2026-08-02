import { useEffect, useState } from 'react'
import { useOrders, useOrderCounts, useWrapPlan, useWrapOrder, useSendOrder, useDeleteOrder, useUnwrapOrder,
  type Order, type OrderStatus, type WrapPlan } from '../lib/orders'
import { EditOrderForm } from './EditOrderForm'
import { ConfirmDialog } from './ConfirmDialog'
import { ManufactureLineButton } from './ManufactureLineButton'
import { QuickAllocateButton } from './QuickAllocateButton'
import { useStock } from '../lib/stock'
import { useProductColours } from '../lib/productColours'
import { qtyClass } from '../lib/allocation'

function OrderCard({ order, onWrap, onSend, onDelete, onEdit, onUnwrap, stockFor, colourOf }: {
  order: Order; onWrap: (o: Order) => void; onSend: (o: Order) => void; onDelete: (o: Order) => void
  onEdit: (o: Order) => void; onUnwrap: (o: Order) => void
  stockFor: (productId: string, sizeCode: string) => number
  colourOf: (productId: string) => string | null
}) {
  const [open, setOpen] = useState(false)
  // Progress is counted in product lines fully allocated, not boxes — a worker
  // cares which products are still outstanding. Boxes are shown as a separate total.
  const productsDone = order.lines.filter((l) => l.qty_allocated >= l.qty_needed).length
  // Empty lines are bottles, not boxes, so they are not part of the box total.
  const boxes = order.lines.reduce((s, l) => s + (l.is_empty ? 0 : l.qty_needed), 0)
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn() }
  const short = order.lines.length - productsDone
  const pct = order.lines.length === 0 ? 0 : Math.round((productsDone / order.lines.length) * 100)

  return (
    <div className="card mb-3">
      <button type="button" aria-label={`expand ${order.customer_name}`} onClick={() => setOpen((o) => !o)}
        className="w-full p-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{order.customer_name}</p>
            {order.invoice_number && <p className="num text-xs muted">#{order.invoice_number}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* One badge answers the only question worth asking of an order. */}
            {order.status === 'wrapped'
              ? <span className="badge badge-neutral">Wrapped · {order.weight_kg} kg</span>
              : short === 0
                ? <span className="badge badge-ok">Ready to wrap</span>
                : <span className="badge badge-warn">{short} short</span>}
            <span aria-hidden="true" className="muted">{open ? '▾' : '▸'}</span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-3">
          <span className="progress flex-1" data-short={short > 0} aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="shrink-0 text-xs muted">
            <span className="num">{productsDone} of {order.lines.length}</span> products allocated
            {' · '}<span className="num">{boxes}</span> boxes
          </span>
        </div>
      </button>

      {/* Delete sits apart from the actions that move an order forward. */}
      <div className="flex items-center gap-2 border-t border-[var(--line)] px-3 py-2">
        {order.status === 'in_progress' && <button type="button" onClick={stop(() => onWrap(order))} className="btn btn-primary btn-sm">Wrap</button>}
        {order.status === 'in_progress' && <button type="button" onClick={stop(() => onEdit(order))} className="btn btn-secondary btn-sm">Edit</button>}
        {order.status === 'wrapped' && <button type="button" onClick={stop(() => onSend(order))} className="btn btn-primary btn-sm">Send out</button>}
        {order.status === 'wrapped' && <button type="button" onClick={stop(() => onUnwrap(order))} className="btn btn-secondary btn-sm">Move back to in progress</button>}
        <button type="button" onClick={stop(() => onDelete(order))} className="btn btn-danger btn-sm ml-auto">Delete</button>
      </div>

      {open && (
        <div className="border-t border-[var(--line)] px-3 py-2">
          {order.notes && <p className="note mb-2">{order.notes}</p>}
          <ul className="divide-y divide-[var(--line)] text-sm">
            {order.lines.map((l) => (
                <li key={l.product_id + l.size_code + String(l.is_empty)}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="swatch" aria-hidden="true"
                    style={colourOf(l.product_id) ? { background: colourOf(l.product_id)! } : undefined} />
                  <span className="min-w-0 flex-1 truncate">
                    {l.product_name}{l.is_empty ? ' Empty' : ''} <span className="muted">· {l.size_code}</span>
                  </span>
                  <span className={`num font-semibold ${qtyClass(l.qty_allocated, l.qty_needed, l.is_empty)}`}>
                    {l.is_empty ? `${l.qty_needed} units` : `${l.qty_allocated}/${l.qty_needed}`}
                  </span>
                  {order.status === 'in_progress' && !l.is_empty && l.qty_allocated < l.qty_needed && (
                    <span className="flex items-center gap-2">
                      {/* Take what the shelf already holds before making more. */}
                      <QuickAllocateButton
                        orderId={order.id} productId={l.product_id} productName={l.product_name}
                        sizeCode={l.size_code} inStock={stockFor(l.product_id, l.size_code)}
                        shortfall={l.qty_needed - l.qty_allocated}
                        customerName={order.customer_name} invoiceNumber={order.invoice_number} />
                      <ManufactureLineButton
                        productId={l.product_id} productName={l.product_name} sizeCode={l.size_code}
                        shortfall={l.qty_needed - l.qty_allocated} inStock={stockFor(l.product_id, l.size_code)}
                        orderId={order.id} customerName={order.customer_name} invoiceNumber={order.invoice_number} />
                    </span>
                  )}
                </li>
            ))}
          </ul>
        </div>
      )}

    </div>
  )
}

type Dialog =
  | { kind: 'wrap-confirm'; order: Order; plan: WrapPlan }
  | { kind: 'send'; order: Order }
  | { kind: 'delete'; order: Order }
  | { kind: 'unwrap'; order: Order }
  | null

export function OrdersPage() {
  const [status, setStatus] = useState<OrderStatus>('in_progress')
  const [editing, setEditing] = useState<Order | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const counts = useOrderCounts().data ?? { in_progress: 0, wrapped: 0 }
  const { data: orders, isLoading } = useOrders(status)
  const wrapPlan = useWrapPlan(); const wrapOrder = useWrapOrder(); const sendOrder = useSendOrder(); const deleteOrder = useDeleteOrder()
  const unwrapOrder = useUnwrapOrder()
  const { data: stock } = useStock()
  const colourOf = useProductColours()
  const stockFor = (productId: string, sizeCode: string) =>
    (stock ?? []).find((s) => s.product_id === productId && s.size_code === sizeCode)?.quantity ?? 0

  // The edit form replaces the list in place, so the browser keeps the scroll
  // position across the swap. Tapping Edit from far down a long list otherwise
  // lands you below the form, looking at nothing.
  useEffect(() => { window.scrollTo(0, 0) }, [editing])

  async function onWrap(order: Order) {
    const r = await wrapPlan.mutateAsync({ orderId: order.id })
    if (!r.ok || !r.plan) return
    if (r.plan.already_full || !r.plan.needs_manufacture) { await wrapOrder.mutateAsync({ orderId: order.id }); return }
    setDialog({ kind: 'wrap-confirm', order, plan: r.plan })
  }

  if (editing) return <EditOrderForm order={editing} onDone={() => setEditing(null)} />

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Orders</h1>
        <div className="segment" role="group" aria-label="order status">
          <button type="button" aria-pressed={status === 'in_progress'} onClick={() => setStatus('in_progress')}>
            In progress ({counts.in_progress})
          </button>
          <button type="button" aria-pressed={status === 'wrapped'} onClick={() => setStatus('wrapped')}>
            Wrapped ({counts.wrapped})
          </button>
        </div>
      </div>

      <div className="p-4">
      {isLoading ? <p className="muted">Loading…</p>
        : (orders ?? []).length === 0 ? <p className="muted">No orders.</p>
        : (orders ?? []).map((o) => <OrderCard key={o.id} order={o} onWrap={onWrap} stockFor={stockFor} colourOf={colourOf}
            onSend={(order) => setDialog({ kind: 'send', order })} onDelete={(order) => setDialog({ kind: 'delete', order })}
            onEdit={(order) => setEditing(order)} onUnwrap={(order) => setDialog({ kind: 'unwrap', order })} />)}

      {dialog?.kind === 'wrap-confirm' && (
        <ConfirmDialog title="Wrap order" confirmLabel="Confirm" busy={wrapOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => { await wrapOrder.mutateAsync({ orderId: dialog.order.id }); setDialog(null) }}
          body={<div>
            {dialog.plan.from_stock.length > 0 && <p>From stock: {dialog.plan.from_stock.map((f) => `${f.qty}× ${f.product_name} ${f.size}`).join(', ')}</p>}
            <p>Recorded as manufactured: {dialog.plan.to_manufacture.map((m) => `${m.qty}× ${m.product_name} ${m.size}`).join(', ')}</p>
          </div>} />
      )}
      {dialog?.kind === 'send' && (
        <ConfirmDialog title="Send out" body="This completes the order and can't be undone." confirmLabel="Send out" busy={sendOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => { await sendOrder.mutateAsync({ orderId: dialog.order.id }); setDialog(null) }} />
      )}
      {dialog?.kind === 'unwrap' && (
        <ConfirmDialog title="Move back to in progress" body="The order returns to in progress so it can be edited. Allocated stock stays on the order." confirmLabel="Move back" busy={unwrapOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => { await unwrapOrder.mutateAsync({ orderId: dialog.order.id }); setDialog(null) }} />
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
