import type { ShipTo } from '../lib/shipTo'

const FIELDS: { key: keyof ShipTo; label: string; numeric?: boolean }[] = [
  { key: 'name', label: 'Name' },
  { key: 'street', label: 'Street' },
  { key: 'suburb', label: 'Suburb' },
  { key: 'state', label: 'State' },
  { key: 'postcode', label: 'Postcode', numeric: true },
]

/** The delivery address on an order: the same five boxes wherever it is edited. */
export function ShipToFields({ value, onChange, hint }: {
  value: ShipTo
  onChange: (next: ShipTo) => void
  hint: string
}) {
  const field = (f: (typeof FIELDS)[number]) => (
    <label key={f.key} className="block"><span className="field-label">{f.label}</span>
      <input aria-label={`ship to ${f.label.toLowerCase()}`} value={value[f.key]}
        inputMode={f.numeric ? 'numeric' : undefined} autoComplete="off"
        onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}
        className={`field mt-1 w-full ${f.numeric ? 'num' : ''}`} /></label>
  )
  return (
    <section className="card space-y-3 p-4" aria-label="ship to">
      <div>
        <h2 className="section-label">Ship to</h2>
        <p className="text-xs muted">{hint}</p>
      </div>
      {FIELDS.slice(0, 2).map(field)}
      <div className="grid grid-cols-[1fr_5rem_6rem] gap-3">
        {FIELDS.slice(2).map(field)}
      </div>
    </section>
  )
}
