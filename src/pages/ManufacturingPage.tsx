import { useState } from 'react'
import { useProducts } from '../lib/products'
import { useOrders, type Order } from '../lib/orders'
import { useRecordManufacture, type ManufactureResult } from '../lib/manufacturing'
import { SearchSelect } from './SearchSelect'

const MESSAGES: Record<string, string> = {
  BAD_QTY: 'Enter a quantity of at least 1.',
  BAD_PRODUCT: "That product isn't available in that size any more.",
  DUP_ORDER: 'The same order was selected twice. Please try again.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

const STALE: Record<string, string> = {
  not_in_progress: 'was wrapped or sent out by someone else — its stock is no longer needed.',
  no_line: 'no longer includes this product.',
  already_full: 'has already been filled by someone else.',
  qty_changed: 'now needs more than this batch can cover.',
}

function orderLabel(r: ManufactureResult): string {
  if (!r.customer_name) return 'That order'
  return r.invoice_number ? `${r.customer_name} (${r.invoice_number})` : r.customer_name
}

function errorMessage(r: ManufactureResult): string {
  if (r.error_code === 'STALE_PLAN') {
    const tail = STALE[r.reason ?? ''] ?? 'is no longer available.'
    return `${orderLabel(r)} ${tail} The list has been refreshed; please re-select.`
  }
  return MESSAGES[r.error_code ?? ''] ?? 'Could not record that run — try again.'
}

function shortfall(o: Order, pid: string, size: string): number {
  const line = o.lines.find((l) => l.product_id === pid && l.size_code === size)
  return line ? line.qty_needed - line.qty_allocated : 0
}

export function ManufacturingPage() {
  const { data: products } = useProducts('KC')
  const { data: orders } = useOrders('in_progress')
  const record = useRecordManufacture()

  const [pid, setPid] = useState('')
  const [size, setSize] = useState('')
  const [qty, setQty] = useState('')
  const [allocate, setAllocate] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const product = (products ?? []).find((p) => p.id === pid)
  const n = Number(qty)
  const validQty = Number.isInteger(n) && n > 0
  const ready = Boolean(pid) && Boolean(size) && validQty

  // Orders still waiting on this exact product + size, oldest first.
  const candidates = ready
    ? (orders ?? [])
        .filter((o) => shortfall(o, pid, size) > 0)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
    : []

  // Effective selection: walk the tick order, keep what still fits the budget.
  // Pure derivation, so Realtime updates and qty edits self-correct.
  const chosen: string[] = []
  let remaining = validQty ? n : 0
  if (allocate) {
    for (const id of selected) {
      const o = candidates.find((c) => c.id === id)
      if (!o) continue
      const need = shortfall(o, pid, size)
      if (need > remaining) continue
      chosen.push(id)
      remaining -= need
    }
  }
  const allocated = (validQty ? n : 0) - remaining

  function toggle(id: string) {
    setError(null)
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }

  function reset() {
    setPid(''); setSize(''); setQty(''); setAllocate(false); setSelected([])
  }

  async function submit() {
    setError(null); setNotice(null)
    const name = product?.name ?? ''
    let r: ManufactureResult
    try {
      r = await record.mutateAsync({ product_id: pid, size_code: size, qty: n, order_ids: allocate ? chosen : [] })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setSelected([]); setError(errorMessage(r)); return }
    setNotice(`Recorded ${n} × ${name} ${size} — ${r.allocated ?? 0} allocated, ${r.to_stock ?? 0} to live stock.`)
    reset()
  }

  return (
    <div className="pb-8">
      <div className="page-head">
        <h1 className="page-title">Record manufacturing</h1>
      </div>

      <div className="space-y-4 p-4">
      <div className="max-w-sm space-y-4">
        <div>
          <p className="field-label mb-1">Product</p>
          <SearchSelect label="product" value={pid} emptyLabel="Choose a product" placeholder="Search products…"
            options={(products ?? []).map((p) => ({ value: p.id, label: p.name, colour: p.colour_hex }))}
            onChange={(v) => { setPid(v); setSize(''); setSelected([]); setError(null) }} />
        </div>

        <div>
          <p className="field-label mb-1">Size</p>
          {/* A product has at most a handful of sizes — pills beat a dropdown for
              a gloved thumb, and they show the whole range at once. */}
          <div role="group" aria-label="size" className="flex flex-wrap gap-2">
            {!product && <p className="text-sm muted">Pick a product first.</p>}
            {(product?.sizes ?? []).map((s) => (
              <button key={s} type="button" aria-pressed={size === s}
                onClick={() => { setSize(s); setSelected([]); setError(null) }}
                className={`pill num ${size === s ? 'pill-active' : ''}`}>{s}</button>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label mb-1 block" htmlFor="mf-qty">Quantity (boxes)</label>
          <input id="mf-qty" aria-label="quantity" type="number" min={1} step={1} value={qty}
            className="field num block w-full"
            onChange={(e) => { setQty(e.target.value); setError(null) }} />
        </div>
      </div>

      {ready && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" aria-label="Allocate to an order" checked={allocate}
            onChange={(e) => { setAllocate(e.target.checked); setSelected([]); setError(null) }} />
          Allocate to an order
        </label>
      )}

      {ready && allocate && (
        <section className="card p-3">
          <h2 className="mb-2 text-sm font-semibold">Orders waiting on {product?.name} {size}</h2>
          {candidates.length === 0 && <p className="text-sm muted">No orders are waiting on this product.</p>}
          <ul className="divide-y">
            {candidates.map((o) => {
              const need = shortfall(o, pid, size)
              const isOn = chosen.includes(o.id)
              const tooBig = !isOn && need > remaining
              return (
                <li key={o.id}>
                  <button type="button" disabled={tooBig} onClick={() => toggle(o.id)}
                    className={`flex w-full items-center justify-between py-2 text-left text-sm ${tooBig ? 'muted' : ''}`}>
                    <span>{isOn ? '☑' : '☐'} {o.customer_name}{o.invoice_number ? ` · ${o.invoice_number}` : ''}</span>
                    <span>needs {need}{tooBig ? ` — only ${remaining} left` : ''}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-sm font-medium">Allocated {allocated} / {n} — {remaining} to live stock.</p>
        </section>
      )}

      {error && <p className="text-[var(--danger)]">{error}</p>}
      {notice && <p className="text-[var(--accent-ink)]">{notice}</p>}

      <button type="button" onClick={submit} disabled={!ready || record.isPending}
        className="btn btn-primary">
        {record.isPending ? 'Recording…' : 'Record manufacturing'}
      </button>
      </div>
    </div>
  )
}
