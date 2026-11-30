import { useEffect, useRef, useState } from 'react'

/** No shelf holds this many boxes; past it the figure is a slip of the finger. */
const MOST = 100_000

/**
 * A popup that asks for one whole number. Opens with the number selected so the
 * first keystroke replaces it; Enter saves and Escape cancels, because the
 * office does this from a keyboard and the warehouse from a tablet.
 */
export function NumberDialog({ title, label, initial, confirmLabel, min, busy, error, onSave, onCancel }: {
  title: string
  label: string
  initial: string
  confirmLabel: string
  /** 0 for a stock level, 1 for boxes made. */
  min: 0 | 1
  busy?: boolean
  /** What the server said about the last attempt. */
  error?: string | null
  onSave: (n: number) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [invalid, setInvalid] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)

  useEffect(() => { box.current?.focus(); box.current?.select() }, [])
  // A refreshed number from the server replaces what was typed against the old one.
  useEffect(() => { setValue(initial) }, [initial])

  const save = () => {
    // Digits only: a text box would otherwise let "1e3" and "0x10" through as numbers.
    const n = /^\d+$/.test(value) ? Number(value) : NaN
    if (Number.isNaN(n) || n < min) {
      setInvalid(min === 0 ? 'Enter a whole number of boxes (0 or more).' : 'Enter a quantity of at least 1.')
      return
    }
    if (n > MOST) {
      setInvalid(`That is more than ${MOST.toLocaleString('en-AU')} boxes. Check the number.`)
      return
    }
    setInvalid(null)
    onSave(n)
  }

  const said = invalid ?? error
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <form className="card w-full max-w-sm p-4 shadow-xl" noValidate
        onSubmit={(e) => { e.preventDefault(); if (!busy) save() }}>
        <h2 className="mb-3 text-lg font-semibold">{title}</h2>
        <label className="block">
          <span className="field-label">{label}</span>
          {/* Text, not number: a number input cannot be selected, and the
              point of opening selected is that typing replaces the figure. */}
          <input ref={box} type="text" inputMode="numeric" autoComplete="off" value={value}
            onChange={(e) => { setValue(e.target.value); setInvalid(null) }}
            className="field mt-1 w-full" />
        </label>
        {said && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{said}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Queued…' : confirmLabel}</button>
        </div>
      </form>
    </div>
  )
}
