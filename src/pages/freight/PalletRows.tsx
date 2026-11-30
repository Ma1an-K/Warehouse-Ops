/* eslint-disable react-refresh/only-export-components -- the draft helpers live beside the component that edits them, as the task interface specifies */
import { useEffect, useRef } from 'react'
import { MAX_PALLETS, type Pallet, type PalletType, type SavedPallet } from '../../lib/freight'

/** What is typed into one row: strings, so a half-typed number is never rewritten. */
export type PalletDraft = { type: PalletType; length_cm: string; width_cm: string; height_cm: string; pallet_kg: string; weight_kg: string }

// pallet_kg is the bare pallet; weight_kg is the pallet with the goods on it, and is what the carriers are told.
const FIELDS = [
  { key: 'length_cm', label: 'length in cm', heading: 'Length (cm)' },
  { key: 'width_cm', label: 'width in cm', heading: 'Width (cm)' },
  { key: 'height_cm', label: 'height in cm', heading: 'Height (cm)' },
  { key: 'pallet_kg', label: 'empty pallet weight in kg', heading: 'Empty pallet (kg)' },
  { key: 'weight_kg', label: 'weight in kg', heading: 'Total weight (kg)' },
] as const

// What an empty pallet weighs, by footprint in cm. Any other size is typed in.
const KNOWN_PALLETS = [
  { a: 117, b: 117, kg: 20 },
  { a: 120, b: 80, kg: 15 },
  { a: 90, b: 65, kg: 5 },
] as const

/** The weight of an empty pallet of this footprint, either way round, or null when it isn't a size we know. */
export function knownPalletKg(length: string, width: string): number | null {
  const l = Number(length), w = Number(width)
  if (length.trim() === '' || width.trim() === '') return null
  const hit = KNOWN_PALLETS.find((k) => (k.a === l && k.b === w) || (k.a === w && k.b === l))
  return hit ? hit.kg : null
}

export const emptyPallet = (weightKg?: number): PalletDraft => ({
  type: 'plain', length_cm: '', width_cm: '', height_cm: '', pallet_kg: '', weight_kg: weightKg === undefined ? '' : String(weightKg),
})

const text = (n: number | null | undefined) => (n == null ? '' : String(n))

/**
 * One row after an edit. A known footprint fills in the empty pallet's weight,
 * and leaving that footprint takes the filled-in weight away again; a weight
 * somebody typed for an odd size is never touched. On a one-pallet order the
 * total follows items + pallet for as long as nobody has typed their own.
 */
export function applyEdit(row: PalletDraft, patch: Partial<PalletDraft>, itemsKg: number, onlyRow: boolean): PalletDraft {
  const next = { ...row, ...patch }
  if ('length_cm' in patch || 'width_cm' in patch) {
    const before = knownPalletKg(row.length_cm, row.width_cm)
    const after = knownPalletKg(next.length_cm, next.width_cm)
    if (after !== null) next.pallet_kg = String(after)
    else if (before !== null && row.pallet_kg === String(before)) next.pallet_kg = ''
  }
  if (onlyRow && !('weight_kg' in patch) && next.pallet_kg !== row.pallet_kg) {
    const auto = (palletKg: string) => String(itemsKg + (positive(palletKg) ?? 0))
    if (row.weight_kg.trim() === '' || row.weight_kg === auto(row.pallet_kg)) next.weight_kg = auto(next.pallet_kg)
  }
  return next
}

/** A typed number, or null when it is blank, not a number, or not above zero. */
function positive(text: string): number | null {
  if (text.trim() === '') return null
  const n = Number(text)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** The pallets to quote, or null while any number is missing or unusable. */
export function toPallets(rows: PalletDraft[]): Pallet[] | null {
  const out: Pallet[] = []
  for (const r of rows) {
    const length_cm = positive(r.length_cm)
    const width_cm = positive(r.width_cm)
    const height_cm = positive(r.height_cm)
    const pallet_kg = positive(r.pallet_kg)
    const weight_kg = positive(r.weight_kg)
    if (length_cm === null || width_cm === null || height_cm === null || pallet_kg === null || weight_kg === null) return null
    out.push({ type: r.type, length_cm, width_cm, height_cm, pallet_kg, weight_kg })
  }
  return out
}

/**
 * The saved rows as the quote form edits them. The warehouse saves sizes only,
 * so a missing weight is estimated: the goods (shared evenly between the
 * pallets) plus the usual empty-pallet weight for the size. On a one-pallet
 * order that is exactly what the form works out itself, so it goes on following
 * the empty pallet until somebody types their own.
 */
export function fromPallets(rows: SavedPallet[], goodsKg: number): PalletDraft[] {
  return rows.map((p) => {
    const length_cm = text(p.length_cm), width_cm = text(p.width_cm)
    // A quote saved before pallets had their own weight: a known size fills it in, anything else is asked for.
    const palletKg = p.pallet_kg ?? knownPalletKg(length_cm, width_cm)
    // Worked out exactly as applyEdit does for one pallet, so the two agree to the last digit.
    const estimate = rows.length === 1
      ? goodsKg + (palletKg ?? 0)
      : Math.round((goodsKg / rows.length + (palletKg ?? 0)) * 10) / 10
    return {
      type: p.type, length_cm, width_cm, height_cm: text(p.height_cm),
      pallet_kg: text(palletKg), weight_kg: text(p.weight_kg ?? estimate),
    }
  })
}

/**
 * The pallets on one order. Fully usable from the keyboard: Add pallet moves
 * focus to the new row. A weight mismatch is only ever a note, never a block.
 */
export function PalletRows({ rows, onChange, orderWeightKg, showErrors }: {
  rows: PalletDraft[]
  onChange: (rows: PalletDraft[]) => void
  orderWeightKg: number
  showErrors: boolean
}) {
  const lengths = useRef<(HTMLInputElement | null)[]>([])
  const focusNew = useRef(false)

  // Focus the new row's length once it exists.
  useEffect(() => {
    if (focusNew.current) {
      focusNew.current = false
      lengths.current[rows.length - 1]?.focus()
    }
  }, [rows.length])

  function edit(i: number, patch: Partial<PalletDraft>) {
    onChange(rows.map((r, j) => (j === i ? applyEdit(r, patch, orderWeightKg, rows.length === 1) : r)))
  }

  const number = (t: string) => (t.trim() === '' ? NaN : Number(t))
  const weights = rows.map((r) => number(r.weight_kg))
  const empties = rows.map((r) => number(r.pallet_kg))
  const allFilled = weights.every(Number.isFinite) && empties.every(Number.isFinite)
  const total = weights.reduce((a, b) => a + b, 0)
  // What the pallets should come to: the goods plus the pallets under them.
  const expected = orderWeightKg + empties.reduce((a, b) => a + b, 0)
  const gap = Math.round(total) - Math.round(expected)
  const mismatch = rows.length >= 2 && allFilled && gap !== 0

  return (
    <div className="space-y-3">
      <label className="flex flex-col gap-1">
        <span className="field-label">Items on the order (kg)</span>
        <input type="number" readOnly tabIndex={-1} className="field w-32" aria-label="Weight of the items on the order in kg"
          value={Math.round(orderWeightKg * 100) / 100} />
        <span className="muted text-xs">Worked out from the boxes on the order. Pallets are on top of this.</span>
      </label>
      {rows.map((r, i) => {
        const n = i + 1
        return (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="field-label">Pallet {n}</span>
              <select aria-label={`Pallet ${n} type`} className="field" value={r.type}
                onChange={(e) => edit(i, { type: e.target.value as PalletType })}>
                <option value="plain">Plain</option>
                <option value="chep">Chep</option>
              </select>
            </label>
            {FIELDS.map((f) => (
              <label key={f.key} className="flex flex-col gap-1">
                <span className="field-label">{f.heading}</span>
                <input
                  ref={f.key === 'length_cm' ? (el) => { lengths.current[i] = el } : undefined}
                  type="number" inputMode="decimal" min="0" step="any" className="field w-24"
                  aria-label={`Pallet ${n} ${f.label}`}
                  aria-invalid={showErrors && positive(r[f.key]) === null ? true : undefined}
                  value={r[f.key]} onChange={(e) => edit(i, { [f.key]: e.target.value })}
                  onWheel={(e) => e.currentTarget.blur()} />
              </label>
            ))}
            {i > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" aria-label={`Remove pallet ${n}`}
                onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                Remove
              </button>
            )}
          </div>
        )
      })}

      {mismatch && (
        <p role="status" className="muted text-xs">
          Pallets add up to {Math.round(total)} kg; the items and empty pallets come to {Math.round(expected)} kg ({Math.abs(gap)} kg {gap < 0 ? 'under' : 'over'}).
        </p>
      )}

      {rows.length < MAX_PALLETS && (
        <button type="button" className="btn btn-secondary btn-sm"
          onClick={() => { focusNew.current = true; onChange([...rows, emptyPallet()]) }}>
          Add pallet
        </button>
      )}
    </div>
  )
}
