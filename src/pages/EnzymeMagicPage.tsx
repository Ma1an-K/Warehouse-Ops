import { useState } from 'react'
import { useProducts } from '../lib/products'
import { useEmRecords, useRecordEmManufacture } from '../lib/enzymeMagic'
import { downloadEmCsv } from '../lib/emCsv'
import { melbourneToday } from '../lib/payweek'

const MESSAGES: Record<string, string> = {
  BAD_QTY: 'Enter a quantity of at least 1.',
  BAD_PRODUCT: "That product isn't available any more.",
  FORBIDDEN: "You're not signed in. Please log in again.",
}

const auDate = (date: string) => {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

type View = 'record' | 'records'

export function EnzymeMagicPage() {
  const today = melbourneToday()
  const [view, setView] = useState<View>('record')
  const [pid, setPid] = useState('')
  const [qty, setQty] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Enzyme Magic reporting reads monthly rather than weekly.
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)

  const { data: products } = useProducts('EM')
  const { data: records } = useEmRecords(from, to)
  const record = useRecordEmManufacture()

  const rows = records ?? []
  const total = rows.reduce((sum, r) => sum + r.quantity, 0)
  const n = Number(qty)
  const ready = Boolean(pid) && Number.isInteger(n) && n > 0

  async function submit() {
    setError(null); setNotice(null)
    const name = (products ?? []).find((p) => p.id === pid)?.name ?? ''
    let r
    try {
      r = await record.mutateAsync({ product_id: pid, qty: n })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(MESSAGES[r.error_code ?? ''] ?? 'Could not record that.'); return }
    setNotice(`Recorded ${n} × ${name}.`)
    setPid(''); setQty('')
  }

  const pill = (v: View, label: string) => (
    <button type="button" onClick={() => { setView(v); setError(null) }}
      className={`pill ${view === v ? 'pill-active' : ''}`}>{label}</button>
  )

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Enzyme Magic</h1>
        <div className="flex flex-wrap gap-2">
          {pill('record', 'Record manufacturing')}
          {pill('records', 'Records')}
        </div>
      </div>

      <div className="p-4">
      {view === 'record' ? (
        <div className="space-y-4">
          <label className="block text-sm">Product
            <select aria-label="product" value={pid}
              onChange={(e) => { setPid(e.target.value); setError(null) }}
              className="field mt-1 block w-full">
              <option value="">—</option>
              {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>

          <label className="block text-sm">Quantity
            <input aria-label="quantity" type="number" min={1} step={1} value={qty}
              onChange={(e) => { setQty(e.target.value); setError(null) }}
              className="field mt-1 block w-32" /></label>

          {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
          {notice && <p className="text-[var(--accent-ink)]">{notice}</p>}

          <button type="button" onClick={submit} disabled={!ready || record.isPending}
            className="btn btn-primary">
            {record.isPending ? 'Recording…' : 'Record'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm">From
                <input aria-label="from date" type="date" value={from} max={today}
                  onChange={(e) => setFrom(e.target.value)} className="field mt-1 block" /></label>
              <label className="text-sm">To
                <input aria-label="to date" type="date" value={to} max={today}
                  onChange={(e) => setTo(e.target.value)} className="field mt-1 block" /></label>
            </div>
            <div className="flex items-center gap-3">
              <span aria-label="range total" className="text-sm font-medium">{total} made</span>
              <button type="button" onClick={() => downloadEmCsv(rows, from, to)}
                className="btn btn-primary btn-sm">Export CSV</button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="grid-table ruled">
              <thead>
                <tr >
                  <th className="px-2 py-1">Date</th>
                  <th className="px-2 py-1">Product</th>
                  <th className="cell-num">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={3} className="px-2 py-2 muted">Nothing recorded in this range.</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id} >
                    <td className="px-2 py-1">{auDate(r.made_on)}</td>
                    <td className="px-2 py-1">{r.product_name}</td>
                    <td className="cell-num">{r.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}
