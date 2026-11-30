import { useState } from 'react'
import { CARRIER_MAX, FREIGHT_COMPANIES, type BookingPrefill, type FreightCompany } from '../../lib/booking'

/**
 * The Booked popup, the same for every Order, pallet or No pallet: who the
 * pick-up is booked through and the Carrier that collects. Both may be left
 * empty, so booking never waits on details nobody has. It opens with what the
 * app already knows (see bookingPrefill). Our driver needs no name, so the
 * Carrier goes away for it. From a keyboard the choices are one radio group
 * (arrow keys), Tab reaches the Carrier, Enter books and Escape cancels.
 */
export function BookDialog({ customer, initial, busy, error, onBook, onCancel }: {
  /** Whose Order this is, under the title. */
  customer: string
  initial: BookingPrefill
  busy?: boolean
  /** What the server said about the last attempt. */
  error?: string | null
  onBook: (booking: BookingPrefill) => void
  onCancel: () => void
}) {
  const [freightCompany, setFreightCompany] = useState<FreightCompany | null>(initial.freightCompany)
  const [carrier, setCarrier] = useState(initial.carrier)
  const driver = freightCompany === 'Our driver'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      role="dialog" aria-modal="true" aria-label="Booked"
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <form className="card max-h-full w-full max-w-sm overflow-y-auto p-4 shadow-xl" noValidate
        onSubmit={(e) => { e.preventDefault(); if (!busy) onBook({ freightCompany, carrier: driver ? '' : carrier.trim() }) }}>
        <h2 className="text-lg font-semibold">Booked</h2>
        <p className="muted mb-3 truncate text-sm">{customer}</p>

        <fieldset>
          <legend className="field-label mb-2">Freight company <span className="font-normal">(optional)</span></legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {FREIGHT_COMPANIES.map((c, i) => (
              <label key={c}
                className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-full border border-[var(--line-strong)] px-2 text-center text-sm font-medium has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--accent-soft)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent)]">
                {/* Opens on the choice already made, else the first, as a radio group does. */}
                <input type="radio" name="freight-company" value={c} className="sr-only"
                  autoFocus={initial.freightCompany ? initial.freightCompany === c : i === 0}
                  checked={freightCompany === c} onChange={() => setFreightCompany(c)} />
                {c}
              </label>
            ))}
          </div>
        </fieldset>

        {!driver && (
          <label className="mt-3 block">
            <span className="field-label">Carrier <span className="font-normal">(optional)</span></span>
            <input type="text" className="field mt-1 w-full" aria-label="Carrier" autoComplete="off" enterKeyHint="done"
              placeholder="e.g. Carrier A" maxLength={CARRIER_MAX} value={carrier} onChange={(e) => setCarrier(e.target.value)} />
          </label>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}

        <div className="mt-4 flex justify-end gap-2">
          {(freightCompany || carrier) && (
            <button type="button" className="btn btn-plain mr-auto" onClick={() => { setFreightCompany(null); setCarrier('') }}>Clear</button>
          )}
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Queued…' : 'Booked'}</button>
        </div>
      </form>
    </div>
  )
}
