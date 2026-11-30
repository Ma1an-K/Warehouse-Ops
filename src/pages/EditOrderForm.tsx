import { useState } from 'react'
import { useProducts } from '../lib/products'
import { useStock } from '../lib/stock'
import { useEditOrder, type EditOrderLine, type Order, type Shortfall } from '../lib/orders'
import { ConfirmDialog } from './ConfirmDialog'
import { qtyClass } from '../lib/allocation'
import { ShipToFields } from './ShipToFields'
import { PurchaseOrderField } from './PurchaseOrderField'
import { EMPTY_SHIP_TO, type ShipTo } from '../lib/shipTo'

const MESSAGES: Record<string, string> = {
  BAD_STATE: 'This order was wrapped or sent out by someone else. The list has been refreshed.',
  NOT_FOUND: 'This order no longer exists.',
  NAME_REQUIRED: 'Customer name is required.',
  NO_LINES: 'An order needs at least one product. Use Delete to remove the whole order.',
  DUP_LINE: 'That product + size is already on the order.',
  BAD_LINE: 'A line has an invalid product, size, or quantity.',
  FORBIDDEN: 'You do not have permission.',
}

// needed/allocated are held as raw text: clearing a field to retype it must not be
// read as 0, or the clamp below would silently deallocate boxes mid-keystroke.
type Row = {
  product_id: string; product_name: string; size_code: string
  needed: string; allocated: string; original: number; is_empty: boolean
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const num = (s: string) => (s.trim() === '' ? null : Number(s))

export function EditOrderForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const { data: products } = useProducts('KC')
  const { data: stock } = useStock()
  const edit = useEditOrder()

  const [customer, setCustomer] = useState(order.customer_name)
  const [invoice, setInvoice] = useState(order.invoice_number ?? '')
  const [purchaseOrder, setPurchaseOrder] = useState(order.purchase_order ?? '')
  const [notes, setNotes] = useState(order.notes ?? '')
  const [shipTo, setShipTo] = useState<ShipTo>(order.ship_to ?? EMPTY_SHIP_TO)
  const [rows, setRows] = useState<Row[]>(order.lines.map((l) => ({
    product_id: l.product_id, product_name: l.product_name, size_code: l.size_code,
    needed: String(l.qty_needed), allocated: String(l.qty_allocated), original: l.qty_allocated, is_empty: l.is_empty,
  })))
  const [pid, setPid] = useState(''); const [size, setSize] = useState('')
  const [addQty, setAddQty] = useState('1')
  const [addAllocate, setAddAllocate] = useState(false)
  const [addEmpty, setAddEmpty] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Which row's allocate popup is open, and the amount being drafted in it.
  // The popup edits form state only — saving the form is still what commits.
  // The amount is a magnitude; `allocMode` carries the direction, so a worker
  // never has to reason about negative numbers.
  const [allocRow, setAllocRow] = useState<number | null>(null)
  const [allocMode, setAllocMode] = useState<'allocate' | 'deallocate'>('allocate')
  const [allocDraft, setAllocDraft] = useState('')
  const [allocMsg, setAllocMsg] = useState<string | null>(null)

  const stockFor = (p: string, s: string) =>
    (stock ?? []).find((r) => r.product_id === p && r.size_code === s)?.quantity ?? 0
  // You can never hold more than the line needs, nor more than the shelf can give back.
  const ceiling = (r: Row) => {
    const need = num(r.needed)
    const fromShelf = r.original + stockFor(r.product_id, r.size_code)
    return need === null ? fromShelf : Math.min(need, fromShelf)
  }

  const product = (products ?? []).find((p) => p.id === pid)

  function setRow(i: number, patch: Partial<Row>) {
    setError(null)
    setRows((cur) => cur.map((r, j) => {
      if (j !== i) return r
      const next = { ...r, ...patch }
      // An empty line is complete by definition — its allocation tracks its need.
      if (next.is_empty) { next.allocated = next.needed; return next }
      // Clamp only against values the worker has actually committed to. An empty
      // field is mid-edit, not a zero, so it never drags the other field down.
      const alloc = num(next.allocated)
      if (alloc !== null && !Number.isNaN(alloc)) {
        next.allocated = String(clamp(alloc, 0, ceiling(next)))
      }
      return next
    }))
  }

  // Returns false and leaves the popup open when the entry is not usable.
  function addRow(): boolean {
    setAddError(null)
    if (!pid) { setAddError('Pick a product.'); return false }
    if (!size) { setAddError('Pick a size.'); return false }
    const qty = num(addQty)
    if (qty === null || !Number.isInteger(qty) || qty < 1) {
      setAddError('Quantity must be a whole number of at least 1.'); return false
    }
    if (rows.some((r) => r.product_id === pid && r.size_code === size && r.is_empty === addEmpty)) {
      setAddError('That product + size is already on the order.'); return false
    }
    // New lines start at zero allocated. Ticking "allocate from live stock" takes
    // as much as the shelf can give, never more than the line needs.
    const allocated = addEmpty ? qty : (addAllocate ? Math.min(qty, stockFor(pid, size)) : 0)
    setRows((cur) => [...cur, {
      product_id: pid, product_name: product?.name ?? '', size_code: size,
      needed: String(qty), allocated: String(allocated), original: 0, is_empty: addEmpty,
    }])
    setPid(''); setSize(''); setAddQty('1'); setAddAllocate(false); setAddEmpty(false)
    return true
  }

  async function save() {
    setError(null); setNotice(null)
    // Reject bad quantities rather than silently coercing them — quietly turning
    // a typo into 1 would change an order without the worker realising.
    const bad = rows.find((r) => {
      const n = num(r.needed)
      return n === null || !Number.isInteger(n) || n < 1
    })
    if (bad) {
      setError(`${bad.product_name} ${bad.size_code} needs a whole quantity of at least 1.`)
      return
    }
    const lines: EditOrderLine[] = rows.map((r) => {
      const needed = Number(r.needed)
      if (r.is_empty) {
        return { product_id: r.product_id, size_code: r.size_code, qty_needed: needed, qty_allocated: needed, is_empty: true }
      }
      const alloc = Math.floor(num(r.allocated) ?? 0) || 0
      return {
        product_id: r.product_id, size_code: r.size_code, qty_needed: needed, is_empty: false,
        // Re-clamp so a half-finished edit can never over-allocate.
        qty_allocated: clamp(alloc, 0, Math.min(needed, r.original + stockFor(r.product_id, r.size_code))),
      }
    })
    let r
    try {
      r = await edit.mutateAsync({ orderId: order.id, customer, invoice: invoice || null, notes: notes || null, lines, shipTo, purchaseOrder })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(MESSAGES[r.error_code ?? ''] ?? 'Could not save the order.'); return }
    const short = (r.shortfalls ?? []) as Shortfall[]
    if (short.length > 0) {
      setNotice(`Saved — but stock ran short: ${short.map((s) => `${s.allocated} of ${s.requested} allocated to ${s.product_name} ${s.size}`).join('; ')}.`)
      return
    }
    onDone()
  }

  return (
    <div className="pb-8">
      {/* These forms replace the list in place, so the header carries the way
          back out — the buttons at the foot of a long form are not it. */}
      <div className="page-head flex items-center gap-2">
        <button type="button" aria-label="back to orders" onClick={onDone}
          className="btn btn-ghost btn-sm -ml-2">‹ Orders</button>
        <h1 className="page-title">Edit order</h1>
      </div>

      <div className="space-y-4 p-4">

      <section className="card space-y-3 p-4">
        <h2 className="section-label">Order</h2>
        <label className="block"><span className="field-label">Customer</span>
          <input aria-label="customer" value={customer} onChange={(e) => { setCustomer(e.target.value); setError(null) }}
            className="field mt-1 w-full" /></label>
        <label className="block"><span className="field-label">Invoice (optional)</span>
          <input aria-label="invoice" value={invoice} onChange={(e) => { setInvoice(e.target.value); setError(null) }}
            className="field num mt-1 w-full" /></label>
        <PurchaseOrderField label="Customer PO (optional)" value={purchaseOrder}
          onChange={(next) => { setPurchaseOrder(next); setError(null) }} />
        <label className="block"><span className="field-label">Notes (optional)</span>
          <textarea aria-label="notes" rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); setError(null) }}
            className="field mt-1 w-full py-2" /></label>
      </section>

      <ShipToFields value={shipTo} onChange={(next) => { setShipTo(next); setError(null) }}
        hint="Where the order is going. Freight starts from this once the order is wrapped." />

      <ul className="space-y-3">
        {rows.map((r, i) => {
          const stripe = (products ?? []).find((p) => p.id === r.product_id)?.colour_hex ?? undefined
          const tone = qtyClass(Number(r.allocated || 0), Number(r.needed || 0), r.is_empty)
          return (
            <li key={r.product_id + r.size_code} className="line-card px-3 py-2"
              style={stripe ? ({ '--stripe': stripe } as React.CSSProperties) : undefined}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-medium">
                  {r.product_name}{r.is_empty ? ' Empty' : ''} <span className="muted">· {r.size_code}</span>
                </span>
                {/* One reading of the line, in the same allocated/needed form the
                    rest of the app uses. Empties are units and always complete. */}
                <span aria-label={`allocated ${r.product_name} ${r.size_code}`}
                  className={`num shrink-0 text-sm font-semibold ${tone}`}>
                  {r.is_empty ? `${r.needed || 0} units` : `${r.allocated || 0}/${r.needed || 0}`}
                </span>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs muted">
                  {r.is_empty ? 'Bottles' : 'Needed'}
                  <input aria-label={`needed ${r.product_name} ${r.size_code}`} type="number" min={1} step={1}
                    value={r.needed} onChange={(e) => setRow(i, { needed: e.target.value })}
                    className="field field-sm num w-16" /></label>
                {!r.is_empty && (
                  <button type="button" aria-label={`allocate ${r.product_name} ${r.size_code}`}
                    onClick={() => { setError(null); setAllocRow(i); setAllocMode('allocate'); setAllocDraft('0'); setAllocMsg(null) }}
                    className="btn btn-secondary btn-sm">Allocate</button>
                )}
                <button type="button" aria-label={`remove ${r.product_name} ${r.size_code}`}
                  onClick={() => { setError(null); setRows((cur) => cur.filter((_, j) => j !== i)) }}
                  className="btn btn-ghost btn-sm ml-auto text-[var(--danger)]">Remove</button>
              </div>
            </li>
          )
        })}
      </ul>

      <button type="button" onClick={() => { setError(null); setAddError(null); setAddOpen(true) }}
        className="btn btn-secondary btn-sm">+ Add product</button>

      {error && <p className="text-[var(--danger)]">{error}</p>}
      {notice && <p className="text-[var(--warn)]">{notice}</p>}

      <div className="flex gap-3">
        <button type="button" onClick={save} disabled={edit.isPending || rows.length === 0}
          className="btn btn-primary">{edit.isPending ? 'Saving…' : 'Save changes'}</button>
        <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
      </div>

      {addOpen && (() => {
        const qty = num(addQty)
        const wanted = qty !== null && Number.isInteger(qty) && qty > 0 ? qty : 0
        const available = pid && size ? stockFor(pid, size) : 0
        const willTake = Math.min(wanted, available)
        return (
          <ConfirmDialog
            title="Add product"
            confirmLabel="Add line"
            onCancel={() => { setAddOpen(false); setAddError(null) }}
            onConfirm={() => { if (addRow()) setAddOpen(false) }}
            body={
              <div className="space-y-3">
                <label className="block">Product
                  <select aria-label="product" value={pid}
                    onChange={(e) => { setPid(e.target.value); setSize(''); setAddError(null) }}
                    className="field mt-1 block w-full">
                    <option value="">—</option>
                    {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></label>

                <label className="block">Size
                  <select aria-label="size" value={size}
                    onChange={(e) => { setSize(e.target.value); setAddError(null) }}
                    className="field mt-1 block w-full">
                    <option value="">—</option>
                    {(product?.sizes ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                  </select></label>

                <label className="block">{addEmpty ? 'Bottles' : 'Quantity'}
                  <input aria-label="new quantity" type="number" min={1} step={1} value={addQty}
                    onChange={(e) => { setAddQty(e.target.value); setAddError(null) }}
                    className="field mt-1 block w-24" /></label>

                <label className="flex items-center gap-2 border-t pt-2">
                  <input type="checkbox" aria-label="empty bottles" checked={addEmpty}
                    onChange={(e) => { setAddEmpty(e.target.checked); setAddAllocate(false); setAddError(null) }} />
                  Empty bottles (counted in bottles, never taken from stock)
                </label>

                {pid && size && !addEmpty && (
                  <>
                    <label className="flex items-center gap-2 border-t pt-2">
                      <input type="checkbox" aria-label="allocate from live stock" checked={addAllocate}
                        onChange={(e) => { setAddAllocate(e.target.checked); setAddError(null) }} />
                      Allocate from live stock now
                    </label>
                    <p className="muted">
                      {available} in live stock.{' '}
                      {!addAllocate
                        ? 'Leave this unticked to add the line with nothing allocated.'
                        : willTake === 0
                          ? 'There is nothing to allocate, so the line will start at 0.'
                          : willTake < wanted
                            ? `Only ${willTake} can be allocated — the other ${wanted - willTake} will stay outstanding.`
                            : `All ${willTake} will be allocated.`}
                    </p>
                  </>
                )}

                {addError && <p role="alert" className="text-[var(--danger)]">{addError}</p>}
              </div>
            } />
        )
      })()}

      {allocRow !== null && rows[allocRow] && (() => {
        const r = rows[allocRow]
        const held = Math.max(0, Math.floor(num(r.allocated) ?? 0) || 0)
        const needed = Math.max(0, Math.floor(num(r.needed) ?? 0) || 0)
        const available = stockFor(r.product_id, r.size_code)
        const stillNeeded = Math.max(0, needed - held)
        // The two independent ceilings: you cannot take boxes the shelf does not
        // have, and you cannot put more on an order than it asked for.
        const maxAllocate = Math.min(stillNeeded, available)
        const maxDeallocate = held
        const max = allocMode === 'allocate' ? maxAllocate : maxDeallocate

        const whyCapped = allocMode === 'deallocate'
          ? `This order only holds ${held}, so that is the most you can return.`
          : available <= stillNeeded
            ? `There ${available === 1 ? 'is' : 'are'} only ${available} in live stock, so that is the most you can allocate.`
            : `This order only needs ${stillNeeded} more, so that is the most you can allocate.`

        const apply = (raw: string) => {
          const n = Math.floor(num(raw) ?? 0) || 0
          if (n > max) {
            setAllocDraft(String(max))
            setAllocMsg(whyCapped)
            return
          }
          setAllocDraft(String(Math.max(0, n)))
          setAllocMsg(null)
        }

        return (
          <ConfirmDialog
            title={`${r.product_name} ${r.size_code}`}
            confirmLabel="Done"
            onCancel={() => setAllocRow(null)}
            onConfirm={() => {
              const n = clamp(Math.floor(num(allocDraft) ?? 0) || 0, 0, max)
              const next = allocMode === 'allocate' ? held + n : held - n
              setRow(allocRow, { allocated: String(next) })
              setAllocRow(null)
            }}
            body={
              <div className="space-y-3">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  <dt>Allocated of needed</dt>
                  <dd className={`num text-right font-semibold ${qtyClass(held, needed)}`}>{held}/{needed}</dd>
                  <dt>Available in live stock</dt>
                  <dd className="num text-right font-medium">{available}</dd>
                </dl>

                <div className="flex gap-4 border-t pt-2">
                  <label className="flex items-center gap-1">
                    <input type="radio" aria-label="allocate mode" checked={allocMode === 'allocate'}
                      onChange={() => { setAllocMode('allocate'); setAllocDraft('0'); setAllocMsg(null) }} />
                    Allocate
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" aria-label="deallocate mode" checked={allocMode === 'deallocate'}
                      onChange={() => { setAllocMode('deallocate'); setAllocDraft('0'); setAllocMsg(null) }} />
                    Deallocate
                  </label>
                </div>

                <p className="muted">
                  {allocMode === 'allocate'
                    ? 'Allocating takes boxes off the shelf and puts them on this order.'
                    : 'Deallocating takes boxes back off this order and returns them to live stock.'}
                </p>

                <label className="block">
                  {allocMode === 'allocate' ? 'Boxes to allocate' : 'Boxes to return'}
                  <input aria-label="allocate amount" type="number" min={0} max={max} step={1} value={allocDraft}
                    onChange={(e) => apply(e.target.value)}
                    className="field ml-2 w-24" /></label>

                {max === 0
                  ? <p className="muted">{allocMode === 'allocate'
                      ? (stillNeeded === 0 ? 'This order already has everything it needs.' : 'There is nothing in live stock to allocate.')
                      : 'Nothing is allocated to this line yet.'}</p>
                  : <p className="muted">Up to {max}. {whyCapped}</p>}

                {allocMsg && <p role="alert" className="text-[var(--warn)]">{allocMsg}</p>}
              </div>
            } />
        )
      })()}
      </div>
    </div>
  )
}
