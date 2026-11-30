import { PURCHASE_ORDER_MAX } from '../lib/scan'

/**
 * The customer's PO number ("Purchase Order No." on the invoice). The head of
 * freight types it into Freight broker 1's second reference, which is how a booking
 * made on the Freight broker 1 website is tied back to its order.
 */
export function PurchaseOrderField({ label, value, onChange }: {
  label: string
  value: string
  onChange: (next: string) => void
}) {
  return (
    <label className="block"><span className="field-label">{label}</span>
      <input aria-label="customer po" value={value} maxLength={PURCHASE_ORDER_MAX}
        autoComplete="off" autoCapitalize="characters" spellCheck={false}
        onChange={(e) => onChange(e.target.value)} className="field num mt-1 w-full" /></label>
  )
}
