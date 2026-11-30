import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSetStockQuantity, useStock, type StockRow } from '../lib/stock'
import { useProductColours } from '../lib/productColours'

function groupRows(rows: StockRow[], by: 'name' | 'size') {
  const groups = new Map<string, StockRow[]>()
  for (const r of rows) {
    const key = by === 'name' ? r.product_name : r.size_code
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
}

function Row({ row, colour }: { row: StockRow; colour: string | null }) {
  const setQty = useSetStockQuantity()
  const [editing, setEditing] = useState(false)
  const [expected, setExpected] = useState(row.quantity)
  const [value, setValue] = useState(String(row.quantity))
  const [error, setError] = useState<string | null>(null)

  function startEdit() {
    setEditing(true)
    setExpected(row.quantity)
    setValue(String(row.quantity))
    setError(null)
  }

  async function save() {
    setError(null)
    const n = Number(value)
    if (!Number.isInteger(n) || n < 0) {
      setError('Enter a whole number of boxes (0 or more).')
      return
    }
    let r
    try {
      r = await setQty.mutateAsync({ product_id: row.product_id, size_code: row.size_code, new_qty: n, expected_qty: expected })
    } catch { setError('Something went wrong — try again.'); return }
    if (r.ok) setEditing(false)
    else if (r.error_code === 'STOCK_CHANGED') {
      setError(`now ${r.detail} — re-check`)
      setExpected(Number(r.detail))
      setValue(String(r.detail))
    }
    else setError('Could not save.')
  }

  return (
    <div className="flex items-center gap-3 py-2">
      <span className="swatch" style={colour ? { background: colour } : undefined} aria-hidden="true" />
      <span className="flex-1">{row.product_name} · <span className="muted">{row.size_code}</span></span>
      {editing ? (
        <>
          <input type="number" min={0} step={1} value={value} disabled={setQty.isPending}
            onChange={(e) => setValue(e.target.value)} className="field w-20" />
          <button type="button" onClick={save} disabled={setQty.isPending}
            className="btn btn-primary btn-sm">
            {setQty.isPending ? 'Queued…' : 'Save'}
          </button>
          <button type="button" onClick={() => { setEditing(false); setError(null); setValue(String(row.quantity)) }}
            className="btn btn-ghost btn-sm">Cancel</button>
        </>
      ) : (
        <>
          <span className="num w-10 text-right font-semibold">{row.quantity}</span>
          <button type="button" aria-label={`edit ${row.product_name} ${row.size_code}`}
            onClick={startEdit} className="btn btn-ghost btn-sm">Edit</button>
        </>
      )}
      {error && <span className="text-sm text-[var(--danger)]">{error}</span>}
    </div>
  )
}

export function StockPage() {
  const { data: rows, isLoading } = useStock()
  const colourOf = useProductColours()
  const [query, setQuery] = useState('')
  const [by, setBy] = useState<'name' | 'size'>('name')
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows ?? []).filter((r) => !q || r.product_name.toLowerCase().includes(q) || r.size_code.toLowerCase().includes(q))
  }, [rows, query])
  const groups = useMemo(() => groupRows(filtered, by), [filtered, by])

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <div className="flex items-center gap-3">
          <h1 className="page-title">Live stock</h1>
          {/* The weekly walk round the shelves, in shelf order. */}
          <Link to="/stock/check" className="btn btn-primary btn-sm ml-auto">Stock check</Link>
        </div>
        <input type="search" placeholder="Search stock…" value={query} onChange={(e) => setQuery(e.target.value)}
          className="field w-full" />
        {/* One control with two halves: the grouping is a single either/or. */}
        <div className="segment" role="group" aria-label="group by">
          <button type="button" aria-pressed={by === 'name'} onClick={() => setBy('name')}>By product</button>
          <button type="button" aria-pressed={by === 'size'} onClick={() => setBy('size')}>By size</button>
        </div>
      </div>

      <div className="p-4">
      {isLoading ? <p className="muted">Loading…</p> : groups.length === 0 ? <p className="muted">No stock to show.</p> : groups.map(([key, groupRowsArr]) => {
        // Closed by default: the headings alone fit on one screen, which is the
        // fastest way to reach the one product you came for.
        const isOpen = open[key] ?? false
        return (
          <div key={key} className="card mb-2">
            {/* Groups start open — the point of this page is to scan down a list,
                not to tap it open one heading at a time. */}
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}
              className="flex w-full items-center justify-between gap-2 px-3 py-3 font-medium">
              <span className="flex min-w-0 items-center gap-3">
                {by === 'name' && (
                  <span className="swatch" aria-hidden="true"
                    style={colourOf(groupRowsArr[0].product_id)
                      ? { background: colourOf(groupRowsArr[0].product_id)! } : undefined} />
                )}
                <span className="truncate">{key}</span>
              </span>
              {/* Closed rows still have to say something useful. */}
              <span className="flex shrink-0 items-center gap-2 text-sm font-normal muted">
                <span className="num">{groupRowsArr.reduce((s, r) => s + r.quantity, 0)}</span> boxes
                <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              </span>
            </button>
            {isOpen && <div className="border-t border-[var(--line)] px-3 pb-2 divide-y divide-[var(--line)]">{groupRowsArr.map((r) => <Row key={r.product_id + r.size_code} row={r} colour={colourOf(r.product_id)} />)}</div>}
          </div>
        )
      })}
      </div>
    </div>
  )
}
