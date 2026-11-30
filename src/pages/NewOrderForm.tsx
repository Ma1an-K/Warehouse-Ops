import { useState } from 'react'
import { useProducts } from '../lib/products'
import { useCreateOrder, type NewOrderLine } from '../lib/orders'
import { SearchSelect } from './SearchSelect'
import { ShipToFields } from './ShipToFields'
import { EMPTY_SHIP_TO, parseShipTo, type ShipTo } from '../lib/shipTo'
import { PurchaseOrderField } from './PurchaseOrderField'

const MESSAGES: Record<string, string> = {
  NAME_REQUIRED: 'Customer name is required.',
  NO_LINES: 'Add at least one product.',
  BAD_LINE: 'A line has an invalid product, size, or quantity.',
  DUP_LINE: 'That product + size is already on the order.',
  FORBIDDEN: 'You do not have permission.',
}

export function NewOrderForm({ onDone }: { onDone: () => void }) {
  const { data: products } = useProducts('KC')
  const create = useCreateOrder()
  const [customer, setCustomer] = useState('')
  const [invoice, setInvoice] = useState('')
  const [purchaseOrder, setPurchaseOrder] = useState('')
  const [allocate, setAllocate] = useState(true)
  const [notes, setNotes] = useState('')
  const [shipTo, setShipTo] = useState<ShipTo>(EMPTY_SHIP_TO)
  const [lineEmpty, setLineEmpty] = useState(false)
  const [lines, setLines] = useState<(NewOrderLine & { name: string })[]>([])
  const [pid, setPid] = useState(''); const [size, setSize] = useState(''); const [qty, setQty] = useState('1')
  const [error, setError] = useState<string | null>(null)

  const product = (products ?? []).find((p) => p.id === pid)

  function addLine() {
    setError(null)
    const n = Number(qty)
    if (!pid || !size || !Number.isInteger(n) || n <= 0) { setError('Pick a product, size, and a whole quantity.'); return }
    if (lines.some((l) => l.product_id === pid && l.size_code === size && l.empty === lineEmpty)) { setError('That product + size is already added.'); return }
    setLines((cur) => [...cur, { product_id: pid, size_code: size, qty: n, empty: lineEmpty, name: product?.name ?? '' }])
    setPid(''); setSize(''); setQty('1'); setLineEmpty(false)
  }

  async function submit() {
    setError(null)
    let r
    try {
      r = await create.mutateAsync({ customer, invoice: invoice || null, allocate, notes: notes || null, shipTo: parseShipTo(shipTo), purchaseOrder: purchaseOrder.trim() || null, lines: lines.map(({ product_id, size_code, qty, empty }) => ({ product_id, size_code, qty, empty })) })
    } catch { setError('Something went wrong — try again.'); return }
    if (r.ok) onDone(); else setError(MESSAGES[r.error_code ?? ''] ?? 'Could not create order.')
  }

  return (
    <div className="pb-8">
      <div className="page-head flex items-center gap-2">
        <button type="button" aria-label="back to orders" onClick={onDone}
          className="btn btn-ghost btn-sm -ml-2">‹ Orders</button>
        <h1 className="page-title">New order</h1>
      </div>

      <div className="space-y-5 p-4">
      <section className="card space-y-3 p-4">
        <h2 className="section-label">Order</h2>
        <label className="block"><span className="field-label">Customer</span>
          <input aria-label="customer" value={customer} onChange={(e) => setCustomer(e.target.value)} className="field mt-1 w-full" /></label>
        <label className="block"><span className="field-label">Invoice (optional)</span>
          <input aria-label="invoice" value={invoice} onChange={(e) => setInvoice(e.target.value)} className="field num mt-1 w-full" /></label>
        <PurchaseOrderField label="Customer PO (optional)" value={purchaseOrder} onChange={setPurchaseOrder} />
        <label className="block"><span className="field-label">Notes (optional)</span>
          <textarea aria-label="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="field mt-1 w-full py-2" /></label>
      </section>

      <ShipToFields value={shipTo} onChange={setShipTo}
        hint="Optional. Freight starts from this once the order is wrapped." />

      <section className="card space-y-3 p-4">
        <h2 className="section-label">Add a product</h2>
        <div>
          <p className="field-label mb-1">Product</p>
          <SearchSelect label="product" value={pid} emptyLabel="Choose a product" placeholder="Search products…"
            options={(products ?? []).map((p) => ({ value: p.id, label: p.name, colour: p.colour_hex }))}
            onChange={(v) => { setPid(v); setSize('') }} />
        </div>
        <div>
          <p className="field-label mb-1">Size</p>
          <div role="group" aria-label="size" className="flex flex-wrap gap-2">
            {!product && <p className="text-sm muted">Pick a product first.</p>}
            {(product?.sizes ?? []).map((s) => (
              <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)}
                className={`pill num ${size === s ? 'pill-active' : ''}`}>{s}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block"><span className="field-label">{lineEmpty ? 'Bottles' : 'Boxes'}</span>
            <input aria-label="quantity" type="number" min={1} step={1} value={qty}
              onChange={(e) => setQty(e.target.value)} className="field num mt-1 block w-24" /></label>
          <label className="check-card flex-1">
            <input type="checkbox" aria-label="empty bottles" checked={lineEmpty} onChange={(e) => setLineEmpty(e.target.checked)} />
            <span className="text-sm">
              Empty bottles
              <span className="block text-xs muted">Counted in units, never stocked</span>
            </span>
          </label>
        </div>
        <button type="button" onClick={addLine} className="btn btn-secondary">Add line</button>
      </section>

      {lines.length > 0 && (
        <ul className="card divide-y divide-[var(--line)]">
          {lines.map((l, i) => (
            <li key={l.product_id + l.size_code} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>{l.name}{l.empty ? ' Empty' : ''} · {l.size_code} <span className="num">× {l.qty}</span>{l.empty ? ' units' : ''}</span>
              <button type="button" aria-label={`remove ${l.name} ${l.size_code}`}
                onClick={() => setLines((cur) => cur.filter((_, j) => j !== i))}
                className="btn btn-danger btn-sm">Remove</button>
            </li>
          ))}
        </ul>
      )}

      <label className="check-card">
        <input type="checkbox" checked={allocate} onChange={(e) => setAllocate(e.target.checked)} />
        <span className="text-sm">
          Allocate from live stock
          <span className="block text-xs muted">Fills what it can from stock as soon as the order is created</span>
        </span>
      </label>

      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={submit} disabled={create.isPending || lines.length === 0}
          className="btn btn-primary flex-1">{create.isPending ? 'Queued…' : 'Create order'}</button>
        <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
      </div>
      </div>
    </div>
  )
}
