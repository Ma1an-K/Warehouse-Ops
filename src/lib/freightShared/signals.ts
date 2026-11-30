// The signals a consignment is matched on: the exact keys (draft id, PO,
// invoice number) and the four checks (weight, pallets, destination, name),
// graded for one order against one consignment. Deciding what to do with them
// is the next step's job; this file only measures.
// Pure: it imports only the types beside it and uses no Deno globals.

import type { Check, Consignment, Evidence, OrderFacts, Snapshot } from './syncTypes'

export const WEIGHT_PER_PALLET_KG = 20
// Weight agrees within 10% of expected or 30 kg, whichever is larger.
const WEIGHT_TOLERANCE_KG = 30

const STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT']
// Capitals only, so "Wash" or "act" in ordinary writing never names a state.
const STATE_RE = new RegExp(`\\b(${STATES.join('|')})\\b`, 'g')
// The first number before the word pallet: "4 Pallets", "1 Pallet", "2 x Pallets".
const PALLETS_RE = /\b(\d+)\s*(?:x\s*)?pallets?\b/i
// Straight, curly and look-alike apostrophes and quotes, as 0063's _mcp_fold
// reads them, removed so "Graham's", "Graham’s" and "Grahams" are one word.
const QUOTES_RE = /['"’‘‛ʼ′`´“”„″]/g

/** Upper-case letters and digits only. */
export function normRef(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

// A PO with no digit once one leading "PO" is dropped ("N/A", "TBA", "Verbal", a bare "PO") is a placeholder.
const hasPoDigit = (n: string) => /[0-9]/.test(n.startsWith('PO') ? n.slice(2) : n)

/**
 * A reference equals the PO, allowing one side a leading "PO" the other lacks.
 * A placeholder PO is never a key, even when the reference says the same.
 */
export function poMatches(ref: string, po: string | null): boolean {
  if (po == null) return false
  const a = normRef(ref)
  const b = normRef(po)
  if (!hasPoDigit(a) || !hasPoDigit(b)) return false
  return a === b || a === `PO${b}` || `PO${a}` === b
}

// Digits with leading zeros dropped; anything with letters is not an invoice number.
function invoiceDigits(s: string): string {
  const n = normRef(s)
  return /^[0-9]+$/.test(n) ? n.replace(/^0+/, '') : ''
}

/** A reference equals the invoice number, ignoring leading zeros. */
export function invoiceMatches(ref: string, invoice: string | null): boolean {
  if (invoice == null) return false
  const a = invoiceDigits(ref)
  return a !== '' && a === invoiceDigits(invoice)
}

/** The pallet count written in the notes, or null when none is. */
export function palletsFromNotes(notes: string | null): number | null {
  const m = notes ? PALLETS_RE.exec(notes) : null
  const n = m ? Number(m[1]) : 0
  return n > 0 ? n : null
}

/** States named as whole words in the notes, each once, in the order they appear. */
export function statesInNotes(notes: string | null): string[] {
  if (!notes) return []
  return [...new Set(Array.from(notes.matchAll(STATE_RE), (m) => m[1]))]
}

// Upper-case words of letters and digits, with apostrophes and quotes removed first.
function words(s: string): string[] {
  return s.replace(QUOTES_RE, '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w !== '')
}

/** The first significant word of a customer name (skipping "The"), or '' when there is none. */
export function nameWord(customer: string): string {
  return words(customer).find((w) => w !== 'THE') ?? ''
}

/** The order's pallet count: its saved quote, else its notes, else null. */
export function orderPallets(o: OrderFacts): number | null {
  const q = o.quoted_pallets
  return typeof q === 'number' && Number.isFinite(q) && q > 0 ? q : palletsFromNotes(o.notes)
}

// Weights are compared in whole tenths of a kilo, so the recorded numbers and
// the verdict agree and no float rounding moves an edge case.
function weightCheck(o: OrderFacts, c: Consignment, pallets: number | null) {
  const expected = Math.round((o.goods_kg + WEIGHT_PER_PALLET_KG * (pallets ?? c.pallet_count ?? 0)) * 10)
  const expected_kg = expected / 10
  if (c.weight_kg == null) return { weight: 'unknown' as Check, expected_kg, actual_kg: null }
  const actual = Math.round(c.weight_kg * 10)
  const diff = Math.abs(actual - expected)
  const weight: Check = diff <= WEIGHT_TOLERANCE_KG * 10 || diff * 10 <= expected ? 'agrees' : 'conflicts'
  return { weight, expected_kg, actual_kg: actual / 10 }
}

function palletsCheck(order: number | null, consignment: number | null): Check {
  if (order == null || consignment == null) return 'unknown'
  return order === consignment ? 'agrees' : 'conflicts'
}

/**
 * The order's notes name a state, but not the consignment's, and its Ship To postcode is not the
 * consignment's either: the order is for somewhere else. Redgum's orders all carry head office as their
 * Ship To, and the state in the notes ("Comments: NSW") is the only thing that says which depot.
 */
export function notedForElsewhere(o: OrderFacts, c: Consignment): boolean {
  const state = c.to_state.trim().toUpperCase()
  const named = statesInNotes(o.notes)
  if (state === '' || named.length === 0 || named.includes(state)) return false
  const postcode = c.to_postcode.trim()
  return postcode === '' || postcode !== (o.ship_postcode ?? '').trim()
}

function destinationCheck(o: OrderFacts, c: Consignment, depots: Snapshot['depots']): Pick<Evidence, 'destination' | 'destination_from'> {
  const postcode = c.to_postcode.trim()
  const ship = (o.ship_postcode ?? '').trim()
  const customer = nameWord(o.customer_name)
  if (postcode !== '' && postcode === ship) return { destination: 'agrees', destination_from: 'ship_to' }
  if (statesInNotes(o.notes).includes(c.to_state.trim().toUpperCase())) return { destination: 'agrees', destination_from: 'notes' }
  // Ahead of the learned depots: those are the customer's, the notes are this order's own.
  if (notedForElsewhere(o, c)) return { destination: 'conflicts', destination_from: 'notes' }
  if (postcode !== '' && customer !== ''
    && depots.some((d) => d.postcode.trim() === postcode && nameWord(d.customer) === customer)) {
    return { destination: 'agrees', destination_from: 'depot' }
  }
  return ship !== '' ? { destination: 'conflicts', destination_from: 'ship_to' } : { destination: 'unknown' }
}

function nameCheck(o: OrderFacts, c: Consignment): Check {
  const word = nameWord(o.customer_name)
  return word !== '' && [...words(c.ref1), ...words(c.to_name)].includes(word) ? 'agrees' : 'conflicts'
}

/** Which exact keys this order holds on the consignment and how each check came out, with the numbers. */
export function evidenceFor(o: OrderFacts, c: Consignment, depots: Snapshot['depots']): Evidence {
  const refs = [c.ref1, c.ref2, c.ref3]
  const keys: Evidence['keys'] = []
  if (o.draft_id != null && c.pending_ids.includes(o.draft_id)) keys.push('draft')
  if (refs.some((r) => poMatches(r, o.purchase_order))) keys.push('po')
  if (refs.some((r) => invoiceMatches(r, o.invoice_number))) keys.push('invoice')

  const order_pallets = orderPallets(o)
  return {
    keys,
    ...weightCheck(o, c, order_pallets),
    pallets: palletsCheck(order_pallets, c.pallet_count),
    order_pallets,
    consignment_pallets: c.pallet_count,
    ...destinationCheck(o, c, depots),
    name: nameCheck(o, c),
  }
}
