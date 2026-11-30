import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProducts } from '../lib/products'
import { useCreateOrder } from '../lib/orders'
import { useScanOrder, ScanError, type ScannedOrder } from '../lib/scan'
import { matchProduct, clientProductName } from '../lib/productMatch'
import { EMPTY_SHIP_TO, parseShipTo, type ShipTo } from '../lib/shipTo'
import { SearchSelect } from './SearchSelect'
import { NewOrderForm } from './NewOrderForm'
import { ShipToFields } from './ShipToFields'
import { PurchaseOrderField } from './PurchaseOrderField'
import { CameraIcon, UploadIcon } from '../app/icons'

const SCAN_MESSAGES: Record<string, string> = {
  // In production this means the scanner address was never set. In the demo it
  // is the expected answer: reading an invoice needs the real AI workflow, and
  // there is no server here to reach it through.
  NOT_CONFIGURED: 'Scanning is the one thing this demo cannot do — it needs the '
    + 'AI workflow that reads the invoice photo, and the demo has no server. '
    + 'Everything else works; use Manual order to add one by hand.',
  NETWORK: "Couldn't reach the scanner. Check the connection and try again — your photo is still here.",
  HTTP: "The scanner couldn't process that image. Try again, or enter the order manually.",
  BAD_RESPONSE: 'The scanner returned something unexpected. Try again, or enter the order manually.',
  UNSUPPORTED_IMAGE: "That photo is in a format the scanner can't read (iPhone HEIC, most likely). "
    + 'Use a JPEG or PNG — on an iPhone, Settings → Camera → Formats → Most Compatible saves photos as JPEG.',
}

const CREATE_MESSAGES: Record<string, string> = {
  NAME_REQUIRED: 'Customer name is required.',
  NO_LINES: 'Add at least one product.',
  BAD_LINE: 'A line has an invalid product, size, or quantity.',
  DUP_LINE: 'That product + size is already on the order.',
  FORBIDDEN: 'You do not have permission.',
}

/** `id` is stable across removals, which index-based open/closed state is not. */
type Row = { id: number; scanned_name: string; product_id: string; size_code: string; qty: string; empty: boolean }

/**
 * Standalone at /upload, and embedded in Orders once a photo has been chosen
 * there — same screen either way, so scanning an order never means leaving the
 * list you started from.
 */
export function UploadOrderPage({ initialFile, onDone, onCancel }: {
  initialFile?: File
  /** Called instead of navigating once the order is created. */
  onDone?: () => void
  /** Called instead of returning to the file picker when the worker backs out. */
  onCancel?: () => void
} = {}) {
  const navigate = useNavigate()
  const { data: products } = useProducts('KC')
  const scan = useScanOrder()
  const create = useCreateOrder()

  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const [allocate, setAllocate] = useState(true)
  const [scanned, setScanned] = useState<ScannedOrder | null>(null)
  const [customer, setCustomer] = useState('')
  const [invoice, setInvoice] = useState('')
  const [purchaseOrder, setPurchaseOrder] = useState('')
  const [notes, setNotes] = useState('')
  const [shipTo, setShipTo] = useState<ShipTo>(EMPTY_SHIP_TO)
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  // Only what the worker has opened. Lines that need a product open themselves.
  const [openLines, setOpenLines] = useState<Record<number, boolean>>({})
  // Typing an order in by hand is the fallback, offered from this same screen.
  const [manual, setManual] = useState(false)

  // Exact first, then token containment — see src/lib/productMatch.ts.
  const resolve = (name: string) => matchProduct(name, products ?? [])

  /**
   * The scanner emits empty-bottle lines as "<official name> Empty" with the
   * quantity in bottles. Strip the suffix so the base product resolves, and
   * carry the flag through.
   */
  function splitEmpty(name: string): { base: string; empty: boolean } {
    const m = /^(.*)\s+empty$/i.exec(name.trim())
    return m ? { base: m[1], empty: true } : { base: name, empty: false }
  }

  async function runScan() {
    if (!file) return
    setError(null)
    setElapsed(0)
    const tick = setInterval(() => setElapsed((n) => n + 1), 1000)
    try {
      const out = await scan.mutateAsync({ file, allocate })
      setScanned(out)
      setCustomer(out.client_name)
      setInvoice(out.invoice_no)
      setPurchaseOrder(out.purchase_order ?? '')
      setNotes(out.notes)
      setShipTo(out.ship_to ?? EMPTY_SHIP_TO)
      const next = out.lines.map((l, i) => {
        const { base, empty } = splitEmpty(l.name)
        return { id: i, scanned_name: l.name, product_id: resolve(clientProductName(out.client_name, base)), size_code: l.size_code, qty: String(l.qty), empty }
      })
      setRows(next)
      // Decided once, here: lines needing attention start open. Deriving it per
      // render would slam a card shut the moment its product was chosen.
      setOpenLines(Object.fromEntries(next.map((r) => [r.id, !r.product_id])))
    } catch (e) {
      const code = e instanceof ScanError ? e.code : 'BAD_RESPONSE'
      const detail = e instanceof ScanError ? e.detail : undefined
      setError((SCAN_MESSAGES[code] ?? SCAN_MESSAGES.BAD_RESPONSE)
        + (detail ? ` (scanner sent: ${detail})` : ''))
    } finally {
      clearInterval(tick)
    }
  }

  // Orders hands over a photo that has already been chosen, so scanning starts
  // straight away rather than asking the worker to pick it a second time.
  const autoScanned = useRef(false)
  const [starting, setStarting] = useState(Boolean(initialFile))
  useEffect(() => {
    if (!initialFile || autoScanned.current) return
    autoScanned.current = true
    void runScan().finally(() => setStarting(false))
  }, [initialFile])

  function setRow(i: number, patch: Partial<Row>) {
    setError(null)
    setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }

  async function submit() {
    setError(null)
    const lines = rows.map((r) => ({ product_id: r.product_id, size_code: r.size_code, qty: Number(r.qty), empty: r.empty }))
    if (lines.some((l) => !l.product_id || !l.size_code)) {
      setError('Pick a product for every line before creating the order.'); return
    }
    if (lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1)) {
      setError('Every line needs a whole quantity of at least 1.'); return
    }
    let r
    try {
      r = await create.mutateAsync({ customer, invoice: invoice || null, notes: notes || null, allocate, lines, shipTo: parseShipTo(shipTo), purchaseOrder: purchaseOrder.trim() || null })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(CREATE_MESSAGES[r.error_code ?? ''] ?? 'Could not create the order.'); return }
    if (onDone) onDone(); else navigate('/orders')
  }

  // ---- Manual ----
  if (manual) {
    return <NewOrderForm onDone={() => { setManual(false); if (onDone) onDone(); else navigate('/orders') }} />
  }

  // ---- Scanning ----
  // Each screen's root carries a distinct key. Without it React reconciles the
  // three branches as the same <div>/<input> positions and REUSES the DOM nodes —
  // the file input's "C:\fakepath\..." value then bleeds into the customer field.
  if (scan.isPending || starting) {
    return (
      <div key="scanning" className="space-y-2 p-4">
        <h1 className="page-title">Reading the order…</h1>
        <p className="muted">{elapsed}s — this usually takes about 20 seconds.</p>
      </div>
    )
  }

  // ---- Review ----
  const unresolved = rows.filter((r) => !r.product_id).length
  if (scanned) {
    return (
      <div key="review" className="pb-8">
        <div className="page-head">
          <div className="flex items-center gap-2">
            {onCancel && (
              <button type="button" aria-label="back to orders" onClick={onCancel}
                className="btn btn-ghost btn-sm -ml-2">‹ Orders</button>
            )}
            <h1 className="page-title">Review scanned order</h1>
          </div>
          <p className="text-sm muted">
            {unresolved > 0
              ? `${unresolved} of ${rows.length} ${rows.length === 1 ? 'line needs' : 'lines need'} a product.`
              : `${rows.length} ${rows.length === 1 ? 'line' : 'lines'} ready.`}
          </p>
        </div>

        <div className="space-y-5 p-4">
          <section className="card space-y-3 p-4">
            <h2 className="section-label">Order</h2>
            <label className="block"><span className="field-label">Customer</span>
              <input aria-label="customer" value={customer} onChange={(e) => { setCustomer(e.target.value); setError(null) }}
                className="field mt-1 w-full" /></label>
            <label className="block"><span className="field-label">Invoice</span>
              <input aria-label="invoice" value={invoice} onChange={(e) => setInvoice(e.target.value)}
                className="field num mt-1 w-full" /></label>
            <PurchaseOrderField label="Customer PO" value={purchaseOrder} onChange={setPurchaseOrder} />
            <label className="block"><span className="field-label">Notes</span>
              <textarea aria-label="notes" value={notes} rows={2} onChange={(e) => setNotes(e.target.value)}
                className="field mt-1 w-full py-2" /></label>
          </section>

          <ShipToFields value={shipTo} onChange={setShipTo}
            hint={scanned.ship_to
              ? 'Read from the invoice. Fix anything that is wrong; freight starts from this.'
              : "The scanner didn't read a delivery address. Add one, or leave it blank."} />

          <div>
            <h2 className="section-label mb-2">Products · {rows.length}</h2>
            <ul className="space-y-3">
              {rows.map((r, i) => {
                const product = (products ?? []).find((p) => p.id === r.product_id)
                const stripe = product?.colour_hex ?? undefined
                const open = openLines[r.id] ?? !r.product_id
                return (
                  <li key={r.id} role="group" aria-label={`line ${i + 1}`} className="line-card"
                    data-unresolved={!r.product_id}
                    style={stripe ? ({ '--stripe': stripe } as React.CSSProperties) : undefined}>
                    {/* Closed, a line is one readable sentence; open, it is the
                        full editor. A line still missing a product opens itself. */}
                    <button type="button" aria-expanded={open} aria-label={`expand line ${i + 1}`}
                      onClick={() => setOpenLines((o) => ({ ...o, [r.id]: !open }))}
                      className="flex w-full items-start justify-between gap-2 text-left">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {product ? `${product.name}${r.empty ? ' Empty' : ''}` : r.scanned_name}
                          {r.size_code && <span className="muted"> · {r.size_code}</span>}
                          <span className="num"> × {r.qty || '—'}</span>
                          <span className="text-sm muted">{r.empty ? ' units' : ' boxes'}</span>
                        </span>
                        {!r.product_id
                          ? <span className="mt-1 block text-xs font-medium text-[var(--warn)]">Unknown product: "{r.scanned_name}"</span>
                          : !open && <span className="block text-xs muted">Scanned as "{r.scanned_name}"</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {!r.product_id && <span className="badge badge-warn">Needs a product</span>}
                        <span aria-hidden="true" className="muted">{open ? '▾' : '▸'}</span>
                      </span>
                    </button>

                    {open && <div className="mt-3 space-y-3 border-t border-[var(--line)] pt-3">
                      <SearchSelect label={`product ${i + 1}`} value={r.product_id}
                        emptyLabel="Choose a product" placeholder="Search products…"
                        options={(products ?? []).map((p) => ({ value: p.id, label: p.name, colour: p.colour_hex }))}
                        onChange={(v) => setRow(i, { product_id: v, size_code: '' })} />

                      <div>
                        <p className="field-label mb-1">Size</p>
                        <div role="group" aria-label={`size ${i + 1}`} className="flex flex-wrap gap-2">
                          {(product?.sizes ?? []).length === 0 && <p className="text-sm muted">Pick a product first.</p>}
                          {(product?.sizes ?? []).map((s) => (
                            <button key={s} type="button" aria-pressed={r.size_code === s}
                              onClick={() => setRow(i, { size_code: s })}
                              className={`pill num ${r.size_code === s ? 'pill-active' : ''}`}>{s}</button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-end gap-3">
                        <label className="block">
                          <span className="field-label">{r.empty ? 'Bottles' : 'Boxes'}</span>
                          <input aria-label={`quantity ${i + 1}`} type="number" min={1} step={1} value={r.qty}
                            onChange={(e) => setRow(i, { qty: e.target.value })}
                            className="field num mt-1 block w-24" /></label>
                        <label className="check-card flex-1">
                          <input type="checkbox" aria-label={`empty ${i + 1}`} checked={r.empty}
                            onChange={(e) => setRow(i, { empty: e.target.checked })} />
                          <span className="text-sm">
                            Empty bottles
                            <span className="block text-xs muted">Counted in units, never stocked</span>
                          </span>
                        </label>
                      </div>

                      <button type="button" aria-label={`remove line ${i + 1}`}
                        onClick={() => { setError(null); setRows((cur) => cur.filter((_, j) => j !== i)) }}
                        className="btn btn-danger btn-sm">Remove line</button>
                    </div>}
                  </li>
                )
              })}
            </ul>
          </div>

          <label className="check-card">
            <input type="checkbox" checked={allocate} onChange={(e) => setAllocate(e.target.checked)} />
            <span className="text-sm">
              Allocate from live stock
              <span className="block text-xs muted">Fills what it can from stock as soon as the order is created</span>
            </span>
          </label>

          {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}

          <div className="flex gap-3">
            <button type="button" onClick={submit} disabled={create.isPending || rows.length === 0}
              className="btn btn-primary flex-1">
              {create.isPending ? 'Creating…' : 'Create order'}</button>
            <button type="button"
              onClick={() => { if (onCancel) { onCancel(); return } setScanned(null); setRows([]); setError(null) }}
              className="btn btn-ghost">{onCancel ? 'Cancel' : 'Start over'}</button>
          </div>
        </div>
      </div>
    )
  }

  // ---- Pick ----
  return (
    <div key="pick" className="pb-8">
      <div className="page-head flex items-center gap-2">
        {onCancel && (
          <button type="button" aria-label="back to orders" onClick={onCancel}
            className="btn btn-ghost btn-sm -ml-2">‹ Orders</button>
        )}
        <h1 className="page-title">New order</h1>
      </div>

      <div className="p-4">
        <section className="card max-w-md space-y-4 p-4">
          <p className="text-sm muted">Take a photo of the invoice, or upload one.</p>

          <div className="grid grid-cols-2 gap-3">
            {/* Both are file inputs; only the camera one asks for the camera. */}
            <label className={`choice ${file ? '' : 'choice-primary'}`}>
              <CameraIcon />
              Take photo
              <input aria-label="order image" type="file" accept="image/jpeg,image/png,image/gif,image/webp"
                capture="environment" className="sr-only"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null) }} />
            </label>
            <label className="choice">
              <UploadIcon />
              Upload
              <input aria-label="order file" type="file" accept="image/jpeg,image/png,image/gif,image/webp"
                className="sr-only"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null) }} />
            </label>
          </div>

          {file && (
            <p className="truncate text-sm">
              <span className="muted">Selected: </span>{file.name}
            </p>
          )}

          <div>
            <p className="field-label mb-1">Allocate from live stock</p>
            <div className="segment" role="group" aria-label="allocate from live stock">
              <button type="button" aria-pressed={allocate} onClick={() => setAllocate(true)}>Yes</button>
              <button type="button" aria-pressed={!allocate} onClick={() => setAllocate(false)}>No</button>
            </div>
            <p className="mt-1 text-xs muted">
              {allocate
                ? 'Fills what it can from stock as soon as the order is created.'
                : 'Nothing is taken from stock; every line starts unallocated.'}
            </p>
          </div>

          {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}

          <button type="button" onClick={runScan} disabled={!file}
            className="btn btn-primary w-full">
            {file ? 'Scan order' : 'Choose an image first'}
          </button>
          <p className="text-center text-xs muted">Scanning takes about 20 seconds.</p>
        </section>

        <div className="mt-4 max-w-md">
          <button type="button" onClick={() => setManual(true)} className="btn btn-plain w-full">
            Manual order
          </button>
          <p className="mt-1 text-center text-xs muted">Type the order in yourself instead.</p>
        </div>

        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-ghost mt-4">Cancel</button>
        )}
      </div>
    </div>
  )
}
