import { useEffect, useRef, useState } from 'react'
import { MAX_PALLETS, type PalletType, type SavedPallet } from '../../lib/freight'

/** One row as typed: text, so a half-typed number is never rewritten. `was` is the saved row it started from. */
type Row = { type: PalletType; length_cm: string; width_cm: string; height_cm: string; was?: SavedPallet }

const SIZES = [
  { key: 'length_cm', label: 'length in cm', heading: 'L' },
  { key: 'width_cm', label: 'width in cm', heading: 'W' },
  { key: 'height_cm', label: 'height in cm', heading: 'H' },
] as const

const blank = (): Row => ({ type: 'plain', length_cm: '', width_cm: '', height_cm: '' })
const text = (n: number | undefined) => (n === undefined ? '' : String(n))

/** A typed size in cm, or null when it is blank, not a plain number, or not above zero. */
function size(t: string): number | null {
  if (!/^\d+(\.\d+)?$/.test(t.trim())) return null
  const n = Number(t)
  return n > 0 ? n : null
}

/**
 * The rows to save, or null while any size is missing. Weights are never asked
 * here; a row keeps the Freight manager's weights only while its footprint is
 * the one they were worked out for.
 */
function toSaved(rows: Row[]): SavedPallet[] | null {
  const out: SavedPallet[] = []
  for (const r of rows) {
    const length_cm = size(r.length_cm), width_cm = size(r.width_cm), height_cm = size(r.height_cm)
    if (length_cm === null || width_cm === null || height_cm === null) return null
    const same = r.was !== undefined && r.was.length_cm === length_cm && r.was.width_cm === width_cm
    out.push({
      type: r.type, length_cm, width_cm, height_cm,
      ...(same && r.was!.pallet_kg !== undefined ? { pallet_kg: r.was!.pallet_kg } : {}),
      ...(same && r.was!.weight_kg !== undefined ? { weight_kg: r.was!.weight_kg } : {}),
    })
  }
  return out
}

/**
 * The warehouse's measuring form: one row per pallet, Plain or Chep, and its
 * length, width and height in cm, all starting empty. No weights. A number
 * keypad on a phone or iPad; from a keyboard, Tab moves through the rows and
 * Enter saves. Escape cancels.
 */
export function MeasureDialog({ title, customer, initial, busy, error, onSave, onLater, onNoPallet, onCancel }: {
  title: string
  /** Whose Order this is, under the title. */
  customer: string
  /** The rows already saved, to correct; none starts one empty row. */
  initial: SavedPallet[]
  busy?: boolean
  /** What the server said about the last attempt. */
  error?: string | null
  onSave: (pallets: SavedPallet[]) => void
  /** Measure later, where it is offered. */
  onLater?: () => void
  /** Not on a pallet after all, where it is offered. */
  onNoPallet?: () => void
  onCancel: () => void
}) {
  const [rows, setRows] = useState<Row[]>(() => initial.length > 0
    ? initial.map((p) => ({ type: p.type, length_cm: text(p.length_cm), width_cm: text(p.width_cm), height_cm: text(p.height_cm), was: p }))
    : [blank()])
  const [showErrors, setShowErrors] = useState(false)
  const lengths = useRef<(HTMLInputElement | null)[]>([])
  const focusRow = useRef<number | null>(0)

  // Opens on the first length, and Add pallet moves to the new row's.
  useEffect(() => {
    if (focusRow.current !== null) {
      lengths.current[focusRow.current]?.focus()
      focusRow.current = null
    }
  }, [rows.length])

  const edit = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  function save() {
    const pallets = toSaved(rows)
    if (!pallets) { setShowErrors(true); return }
    onSave(pallets)
  }

  const said = showErrors && !toSaved(rows)
    ? `Fill in every pallet's length, width and height${onLater ? ', or choose Measure later' : ''}.`
    : error
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <form className="card max-h-full w-full max-w-sm overflow-y-auto p-4 shadow-xl" noValidate
        onSubmit={(e) => { e.preventDefault(); if (!busy) save() }}>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="muted mb-3 truncate text-sm">{customer}</p>

        <div className="grid grid-cols-[4.75rem_1fr_1fr_1fr_1.75rem] items-center gap-x-1.5 gap-y-2">
          <span className="field-label">Pallet</span>
          {SIZES.map((s) => <span key={s.key} className="field-label">{s.heading} (cm)</span>)}
          <span />
          {rows.map((r, i) => {
            const n = i + 1
            return (
              <div key={i} className="contents">
                <select aria-label={`Pallet ${n} type`} className="field px-1" value={r.type}
                  onChange={(e) => edit(i, { type: e.target.value as PalletType })}>
                  <option value="plain">Plain</option>
                  <option value="chep">Chep</option>
                </select>
                {SIZES.map((s) => (
                  <input key={s.key}
                    ref={s.key === 'length_cm' ? (el) => { lengths.current[i] = el } : undefined}
                    type="text" inputMode="decimal" autoComplete="off" enterKeyHint="done"
                    className="field w-full min-w-0 px-2" aria-label={`Pallet ${n} ${s.label}`}
                    aria-invalid={showErrors && size(r[s.key]) === null ? true : undefined}
                    value={r[s.key]} onChange={(e) => edit(i, { [s.key]: e.target.value })} />
                ))}
                {rows.length > 1
                  ? <button type="button" className="btn btn-ghost btn-sm px-1" aria-label={`Remove pallet ${n}`}
                      onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
                  : <span />}
              </div>
            )
          })}
        </div>

        {rows.length < MAX_PALLETS && (
          <button type="button" className="btn btn-secondary btn-sm mt-3"
            onClick={() => { focusRow.current = rows.length; setRows([...rows, blank()]) }}>
            Add pallet
          </button>
        )}

        {said && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{said}</p>}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {onNoPallet && <button type="button" onClick={onNoPallet} disabled={busy} className="btn btn-plain mr-auto">No pallet</button>}
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          {onLater && <button type="button" onClick={onLater} disabled={busy} className="btn btn-secondary">Measure later</button>}
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Queued…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}
