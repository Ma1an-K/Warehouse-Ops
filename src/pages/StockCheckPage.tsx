import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStock } from '../lib/stock'
import { useProductColours } from '../lib/productColours'
import { SHELF_LIST, resolveShelfList, type ShelfRow } from '../lib/stockCheckList'
import {
  itemFor, melbourneDay, useCheckCorrect, useCheckManufacture, useCheckSetQuantity, useCheckUncheck,
  useDiscardCheck, useFinishCheck, useOpenStockCheck, type CheckItem, type CheckResult,
} from '../lib/stockCheck'
import { ConfirmDialog } from './ConfirmDialog'
import { NumberDialog } from './NumberDialog'

const rowKey = (r: ShelfRow) => `${r.stock.product_id}|${r.size}`

/**
 * A fix in progress: which row, which fix, the stock figure it is made against,
 * and the check that was open when the popup opened. The check is held here
 * because the live one can vanish behind the popup, and a save must then be
 * refused, not quietly start a new check.
 */
type Fixing = {
  row: ShelfRow; kind: 'change' | 'manufacture'; expected: number; checkId: string | null; error: string | null
}

const MESSAGES: Record<string, string> = {
  BAD_QTY: 'Enter a quantity of at least 1.',
  BAD_TARGET: "That product isn't available in that size any more.",
  BAD_PRODUCT: "That product isn't available in that size any more.",
  HAS_FIX: 'This row already has a fix on it.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

function Row({ row, item, colour, fixesOpen, said, busy, onCorrect, onIncorrect, onCancel, onUndo, onFix }: {
  row: ShelfRow
  item: CheckItem | undefined
  colour: string | null
  fixesOpen: boolean
  said: string | undefined
  busy: boolean
  onCorrect: () => void
  onIncorrect: () => void
  onCancel: () => void
  onUndo: () => void
  onFix: (kind: Fixing['kind']) => void
}) {
  const label = `${row.name} ${row.size}`
  const fixed = item?.result === 'incorrect'
  const fixes = (
    <>
      <button type="button" disabled={busy} onClick={() => onFix('manufacture')} className="btn btn-plain btn-sm">Manufacture</button>
      <button type="button" disabled={busy} onClick={() => onFix('change')} className="btn btn-plain btn-sm">Change stock level</button>
    </>
  )
  return (
    <li aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <span className="swatch" style={colour ? { background: colour } : undefined} aria-hidden="true" />
      <span className="min-w-[9rem] flex-1">
        <span className="font-medium">{row.name}</span>
        {row.heading !== row.size && <span className="muted"> · {row.size}</span>}
        {/* What the check did to this row sits with its name, so the buttons keep their line. */}
        {fixed && (
          <span className="block text-sm muted">
            {item.qty_set !== null && <span className="num">{item.qty_seen} → {item.qty_set}</span>}
            {item.qty_set !== null && item.manufactured > 0 && ' · '}
            {item.manufactured > 0 && <span>Manufactured {item.manufactured} · now {row.stock.quantity}</span>}
          </span>
        )}
      </span>
      <span className="w-24 text-right text-sm">
        <span className="num text-base font-semibold">{row.stock.quantity}</span> <span className="muted">boxes</span>
      </span>
      <span className="flex flex-wrap items-center justify-end gap-2 sm:min-w-[11rem]">
        {item?.result === 'correct' ? (
          <>
            <span className="badge badge-ok">✓ Correct</span>
            <button type="button" disabled={busy} onClick={onUndo} aria-label={`undo ${label}`}
              className="btn btn-ghost btn-sm">Undo</button>
          </>
        ) : fixed ? fixes : fixesOpen ? (
          <>
            {fixes}
            <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm">Cancel</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={onCorrect} aria-label={`correct ${label}`}
              className="btn btn-primary btn-sm">Correct</button>
            <button type="button" disabled={busy} onClick={onIncorrect} aria-label={`incorrect ${label}`}
              className="btn btn-plain btn-sm">Incorrect</button>
          </>
        )}
      </span>
      {said && <span role="status" className="w-full text-right text-sm text-[var(--danger)]">{said}</span>}
    </li>
  )
}

export function StockCheckPage() {
  const { data: stock, isLoading: stockLoading, isError: stockFailed } = useStock()
  const { data: check, isLoading: checkLoading } = useOpenStockCheck()
  const colourOf = useProductColours()
  const navigate = useNavigate()
  const correct = useCheckCorrect()
  const setQty = useCheckSetQuantity()
  const manufacture = useCheckManufacture()
  const uncheck = useCheckUncheck()
  const finish = useFinishCheck()
  const discard = useDiscardCheck()

  const shelf = useMemo(() => resolveShelfList(stock ?? []), [stock])
  const rows = useMemo(() => shelf.sections.flatMap((s) => s.rows), [shelf])
  const [fixesOpen, setFixesOpen] = useState<Record<string, boolean>>({})
  const [said, setSaid] = useState<Record<string, string>>({})
  const [fixing, setFixing] = useState<Fixing | null>(null)
  const [confirming, setConfirming] = useState<'finish' | 'discard' | null>(null)
  const [closed, setClosed] = useState(false)
  const [pageError, setPageError] = useState('')

  const checkId = check?.id ?? null
  const answered = rows.filter((r) => itemFor(check, r))
  const done = answered.length
  // Everything on the shelf list with no answer, in shelf order. A product the
  // catalogue has lost is one of them: it was not checked either.
  const unchecked = useMemo(() => {
    const got = new Set(answered.map((r) => `${r.name}|${r.size}`))
    return SHELF_LIST.flatMap((s) => s.rows).filter((r) => !got.has(`${r.name}|${r.size}`))
  }, [answered])

  // A check that disappears while this screen is open was closed somewhere
  // else. Say so: otherwise the rows just reset and the counter is left guessing.
  const lastCheckId = useRef<string | null>(null)
  const closedHere = useRef(false)
  useEffect(() => {
    if (lastCheckId.current && !checkId && !closedHere.current) setClosed(true)
    if (checkId) closedHere.current = false
    lastCheckId.current = checkId
  }, [checkId])
  const busy = correct.isPending || setQty.isPending || manufacture.isPending || uncheck.isPending

  const say = (row: ShelfRow, text: string) => setSaid((s) => ({ ...s, [rowKey(row)]: text }))
  const hush = (row: ShelfRow) => setSaid((s) => {
    const rest = { ...s }
    delete rest[rowKey(row)]
    return rest
  })

  /** Turns a refusal into words. Returns the text, having dealt with the page-level cases. */
  const refusal = (r: CheckResult): string => {
    if (r.error_code === 'CHECK_CLOSED') { setClosed(true); return '' }
    if (r.error_code === 'STOCK_CHANGED') return `now ${r.detail} — re-check`
    return MESSAGES[r.error_code ?? ''] ?? 'Could not save.'
  }

  const target = (row: ShelfRow, check_id: string | null) => ({
    product_id: row.stock.product_id, size_code: row.size, position: row.position, check_id,
  })

  async function markCorrect(row: ShelfRow) {
    hush(row); setClosed(false)
    let r: CheckResult
    try { r = await correct.mutateAsync({ ...target(row, checkId), expected_qty: row.stock.quantity }) }
    catch { say(row, 'Something went wrong — try again.'); return }
    if (!r.ok) { const text = refusal(r); if (text) say(row, text) }
  }

  async function undo(row: ShelfRow) {
    if (!checkId) return
    hush(row)
    let r: CheckResult
    try { r = await uncheck.mutateAsync({ check_id: checkId, product_id: row.stock.product_id, size_code: row.size }) }
    catch { say(row, 'Something went wrong — try again.'); return }
    if (!r.ok) { const text = refusal(r); if (text) say(row, text) }
  }

  async function saveFix(n: number) {
    if (!fixing) return
    const { row, kind, expected } = fixing
    // Enter on the untouched figure is a change of mind, not a correction to record.
    if (kind === 'change' && n === expected) { setFixing(null); return }
    setClosed(false)
    let r: CheckResult
    try {
      r = kind === 'change'
        ? await setQty.mutateAsync({ ...target(row, fixing.checkId), new_qty: n, expected_qty: expected })
        : await manufacture.mutateAsync({ ...target(row, fixing.checkId), qty: n })
    } catch { setFixing({ ...fixing, error: 'Something went wrong — try again.' }); return }
    if (r.ok) { setFixing(null); hush(row); setFixesOpen((o) => ({ ...o, [rowKey(row)]: false })); return }
    const text = refusal(r)
    if (!text) { setFixing(null); return }
    // The stock moved under the counter: keep the popup, against the fresh number.
    if (r.error_code === 'STOCK_CHANGED') { say(row, text); setFixing({ ...fixing, expected: Number(r.detail), error: text }) }
    else setFixing({ ...fixing, error: text })
  }

  async function doFinish() {
    if (!checkId) return
    setConfirming(null); setPageError('')
    let r: CheckResult
    closedHere.current = true
    try { r = await finish.mutateAsync({ check_id: checkId, unchecked }) }
    catch { setPageError('Something went wrong — try again.'); return }
    if (r.ok) navigate('/stock/checks')
    else { const text = refusal(r); if (text) setPageError(text === 'Could not save.' ? 'Could not finish the check.' : text) }
  }

  async function doDiscard() {
    if (!checkId) return
    setConfirming(null); setPageError('')
    let r: CheckResult
    closedHere.current = true
    try { r = await discard.mutateAsync({ check_id: checkId }) }
    catch { setPageError('Something went wrong — try again.'); return }
    if (!r.ok) { const text = refusal(r); if (text) setPageError(text) }
  }

  const loading = stockLoading || checkLoading
  return (
    <div className="pb-8">
      <div className="page-head space-y-1">
        <div className="flex items-center gap-3">
          <h1 className="page-title">Stock check</h1>
          <Link to="/stock/checks" className="btn btn-ghost btn-sm ml-auto">Past checks</Link>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 text-sm">
          <span className="font-medium">{done} of {shelf.total} checked</span>
          {check && (
            <span className="muted">Started by {check.started_by_name ?? 'someone'}, {melbourneDay(check.started_at)}</span>
          )}
        </div>
      </div>

      <div className="space-y-4 p-4">
        {closed && (
          <p role="alert" className="card border-[var(--warn)] p-3 text-sm">
            This check was finished or discarded on another device.
          </p>
        )}
        {stockFailed ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            Couldn't load the stock list. Check the connection and reload.
          </p>
        ) : loading ? <p className="muted">Loading…</p> : shelf.sections.map((section) => section.rows.length > 0 && (
          <section key={section.heading} className="card">
            <h2 className="border-b border-[var(--line)] px-3 py-2 text-sm font-semibold uppercase tracking-wide muted">
              {section.heading}
            </h2>
            <ul className="divide-y divide-[var(--line)] px-3">
              {section.rows.map((row) => (
                <Row key={row.position} row={row} item={itemFor(check, row)} colour={colourOf(row.stock.product_id)}
                  fixesOpen={fixesOpen[rowKey(row)] ?? false} said={said[rowKey(row)]} busy={busy}
                  onCorrect={() => markCorrect(row)}
                  onIncorrect={() => { hush(row); setFixesOpen((o) => ({ ...o, [rowKey(row)]: true })) }}
                  onCancel={() => setFixesOpen((o) => ({ ...o, [rowKey(row)]: false }))}
                  onUndo={() => undo(row)}
                  onFix={(kind) => setFixing({ row, kind, expected: row.stock.quantity, checkId, error: null })} />
              ))}
            </ul>
          </section>
        ))}

        {/* A product that has dropped out of the catalogue must not vanish quietly. */}
        {!loading && !stockFailed && shelf.missing.length > 0 && (
          <p className="text-sm muted">
            Not found in the catalogue: {shelf.missing.map((x) => `${x.name} ${x.size}`).join(', ')}.
          </p>
        )}

        {pageError && <p role="alert" className="text-sm text-[var(--danger)]">{pageError}</p>}
        {check && (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setConfirming('discard')} className="btn btn-ghost">Discard</button>
            <button type="button" disabled={finish.isPending || done === 0}
              onClick={() => (unchecked.length > 0 ? setConfirming('finish') : doFinish())}
              className="btn btn-primary">Finish check</button>
          </div>
        )}
      </div>

      {fixing && (fixing.kind === 'change' ? (
        <NumberDialog title="Change stock level" label={`${fixing.row.name} ${fixing.row.size} — boxes on the shelf`}
          initial={String(fixing.expected)} confirmLabel="Save" min={0}
          busy={setQty.isPending} error={fixing.error} onSave={saveFix} onCancel={() => setFixing(null)} />
      ) : (
        <NumberDialog title="Record a manufacture" label={`${fixing.row.name} ${fixing.row.size} — boxes made`}
          initial="" confirmLabel="Record" min={1}
          busy={manufacture.isPending} error={fixing.error} onSave={saveFix} onCancel={() => setFixing(null)} />
      ))}

      {confirming === 'finish' && (
        <ConfirmDialog title="Finish check?" confirmLabel="Finish check" busy={finish.isPending}
          body={`${unchecked.length} ${unchecked.length === 1 ? 'product has' : 'products have'} not been checked. Finish anyway?`}
          onConfirm={doFinish} onCancel={() => setConfirming(null)} />
      )}
      {confirming === 'discard' && (
        <ConfirmDialog title="Discard this check?" confirmLabel="Discard" busy={discard.isPending}
          body="The check's record is deleted. Stock numbers already changed stay changed."
          onConfirm={doDiscard} onCancel={() => setConfirming(null)} />
      )}
    </div>
  )
}
