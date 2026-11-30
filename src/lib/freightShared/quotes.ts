// The shapes a freight quote, draft and job travel in, shared by the order
// screens and the demo's stand-in for the freight function. In production the
// function talks to the brokers and trims their replies down to these; the
// browser never sees anything else.

export type FreightExtra = 'tail_lift' | 'residential' | 'hand_unload' | 'crane' | 'authority_to_leave'
export type PalletType = 'plain' | 'chep'
// weight_kg is the whole pallet, goods and all, and is what a carrier is told.
// pallet_kg is the bare pallet: the app keeps it with a saved quote; nothing here reads it.
export type Pallet = { type: PalletType; length_cm: number; width_cm: number; height_cm: number; weight_kg: number; pallet_kg?: number }
export type Destination = {
  source: 'address_book' | 'suburb'
  broker1_location_id?: number; name?: string; street?: string
  suburb: string; state: string; postcode: string
}
// pickup_at is the pick-up the freight desk chose, as a Melbourne wall-clock
// "YYYY-MM-DDTHH:MM"; without it prices are for the next working morning.
// item_description is what Freight broker 2 is told is on the pallets.
export type QuoteInput = { destination: Destination; pallets: Pallet[]; extras: FreightExtra[]; pickup_at?: string; item_description?: string }
export type FreightQuote = {
  courier: string; service: string; account: string
  days: number | null; before_gst: number; gst: number; total: number
  /** The day the carrier expects to deliver, "YYYY-MM-DD", when it says. */
  eta?: string | null
  /** Freight broker 2 only: what a job for this exact service is created with. */
  book?: Broker2Service
  /** Freight broker 1 only: what a draft for this exact service is created with. */
  draft?: Broker1Service
}
// Freight broker 1's own ids for a quoted route: the carrier, its service, and the account it is priced on.
export type Broker1Service = { carrier_id: number; service_id: number; account_id: number; company_account_id: number }
// Freight broker 2's own numbers for a quoted service. job_type is 2 for a business delivery, 3 for a home one.
export type Broker2Service = { carrier_id: number; service_code: string; job_type: 2 | 3 }
// contact, phone and email are who receives at that address, for the freight desk to check before booking.
export type AddressBookEntry = {
  id: number; name: string; street: string; suburb: string; state: string; postcode: string
  contact?: string; phone?: string; email?: string
}
export type Suburb = { suburb: string; state: string; postcode: string }
export const MAX_PALLETS = 20

/** The day in a carrier's date or date-time, or null when it is not one. */
export function dayOf(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})/.exec(v) : null
  return m && !m[1].startsWith('0001') ? m[1] : null
}

// The despatch date Freight broker 1 prices against: 09:00 on the next Monday-to-Friday
// in Melbourne, as a wall-clock string with no offset.
export function nextBusinessDay9am(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  // UTC arithmetic on the Melbourne calendar date, so the server's own zone never matters.
  const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day')))
  do d.setUTCDate(d.getUTCDate() + 1)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T09:00:00`
}

/** Who receives the delivery. Every part is optional. */
export type JobContact = { name?: string; phone?: string; email?: string }
export type Broker2Job = { job_id: number; consignment: string | null }


/** A draft made at Freight broker 1: its id there and the number its website shows. */
export type Broker1Draft = { draft_id: number; number: string | null }
