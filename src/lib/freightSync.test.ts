import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { MockInstance } from 'vitest'
import { queryClient } from './queryClient'
import type { Order, SavedFreight } from './orders'
import {
  attachChoices, autoLineFor, consignmentParts, evidenceText, foundText, health, markHeadline, marksFor, offers, pickedUpAt,
  unmatchedRecent, useCheckNow, useConfirmConsignment, useDismissConsignment, useFreightSync, useRejectConsignment,
  type Decision, type Evidence, type LinkKind, type OrderMark, type StoredConsignment, type SyncData, type SyncLink,
} from './freightSync'

// ---- the database, as the hooks see it ------------------------------------------------------

type Op = [string, unknown[]]
const tables: Record<string, (ops: Op[]) => { data: unknown; error: unknown }> = {}
const queries: { table: string; ops: Op[] }[] = []
// A PostgREST builder: every filter returns it, and awaiting it answers from `tables`.
function builder(table: string) {
  const ops: Op[] = []
  queries.push({ table, ops })
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'gte', 'or', 'eq', 'order', 'limit']) b[m] = (...a: unknown[]) => { ops.push([m, a]); return b }
  b.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(tables[table](ops)).then(ok, fail)
  return b
}
const rpcMock = vi.fn()
const getSession = vi.fn()
const channelOn = vi.fn()
const channelMock = { on: channelOn, subscribe: () => channelMock }
channelOn.mockReturnValue(channelMock)
vi.mock('./supabase', () => ({
  supabase: {
    from: (t: string) => builder(t),
    rpc: (...a: unknown[]) => rpcMock(...a),
    auth: { getSession: (...a: unknown[]) => getSession(...a) },
    channel: () => channelMock,
    removeChannel: () => {},
  },
}))

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)

// ---- fixtures ------------------------------------------------------------------------------

// Wednesday 25 November 2026, 1pm in Melbourne (AEDT, UTC+11).
const NOW = new Date('2026-11-25T02:00:00Z')
const MIN = 60_000
const DAY = 24 * 60 * MIN
const ago = (ms: number, from = NOW) => new Date(from.getTime() - ms).toISOString()

// Vale Street Distributors, Grange Hotel SA, PO PO-55120, as the sync stores it after the detail read.
const consignment = (carrier_id: number, over: Partial<StoredConsignment> = {}): StoredConsignment => ({
  carrier: 'broker1', carrier_id, number: `MS${carrier_id}`, carrier_consignment_id: null,
  ref1: 'VALE STREET DISTRIBUTORS', ref2: 'PO-55120', ref3: '',
  to_name: 'VALE STREET DISTRIBUTORS PTY LTD', to_suburb: 'GRANGE', to_postcode: '5033', to_state: 'SA',
  created_at: '2026-11-24T00:48:35.887Z', status_id: 3, status_name: 'Manifested', status_at: '2026-11-24T00:49:03.027Z',
  left_at: null, delayed: false, cancelled: false, delivered: false, pallet_count: 1, weight_kg: 140, pending_ids: [], is_test: false, carrier_name: null,
  state: 'matched', decision: { kind: 'none' }, ...over,
})
// Cloverfield, Elizabeth Park SA, no PO. Booked at the spec sketch's 11:29am: that is Freight broker 1's
// manifest time (00:29:28Z); the real Unmanifested entry, the sync's created_at, is 80 seconds earlier.
const cloverfield = consignment(70011354, {
  ref1: 'Cloverfield Contract Cleaning', ref2: 'Priya 20/11', to_name: 'Cloverfield Contract Cleaning',
  to_suburb: 'ELIZABETH PARK', to_postcode: '5109', to_state: 'SA',
  created_at: '2026-11-24T00:29:28.293Z', pallet_count: 1, weight_kg: 190,
})
const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  keys: [], weight: 'agrees', expected_kg: 139, actual_kg: 140, pallets: 'agrees', order_pallets: 1, consignment_pallets: 1,
  destination: 'unknown', name: 'agrees', ...over,
})
const link = (carrier_id: number, order_ref: string, kind: LinkKind, over: Partial<SyncLink> = {}): SyncLink => ({
  carrier: 'broker1', carrier_id, order_ref, kind, applied: null, evidence: null, ...over,
})
const data = (over: Partial<SyncData> = {}): SyncData => ({ consignments: [], links: [], lastRun: null, lastGoodRun: null, ...over })
const marked = (carrier_id: number, decision: Decision, over: Partial<StoredConsignment> = {}) =>
  consignment(carrier_id, { state: 'suggested', decision, ...over })

// ---- evidence ------------------------------------------------------------------------------

describe('evidenceText', () => {
  it('describes evidence', () => {
    expect(evidenceText(evidence({ keys: ['po'], weight: 'agrees', pallets: 'agrees' }))).toBe('PO ✓ · weight ✓ · pallets ✓')
    expect(evidenceText(evidence({ keys: [], weight: 'agrees', pallets: 'unknown' }))).toBe('No PO, weight fits')
  })

  it('names the other keys, and leaves out what is unknown', () => {
    expect(evidenceText(evidence({ keys: ['draft'], pallets: 'unknown' }))).toBe('Draft ✓ · weight ✓')
    expect(evidenceText(evidence({ keys: ['invoice'], weight: 'unknown', pallets: 'unknown' }))).toBe('Invoice ✓')
    expect(evidenceText(evidence({ keys: ['draft', 'po', 'invoice'] }))).toBe('Draft ✓ · PO ✓ · invoice ✓ · weight ✓ · pallets ✓')
    expect(evidenceText(evidence({ keys: [], pallets: 'agrees' }))).toBe('No PO, weight fits · pallets ✓')
  })

  it('says when a check disagrees', () => {
    expect(evidenceText(evidence({ keys: ['po'], weight: 'conflicts', pallets: 'conflicts' }))).toBe("PO ✓ · weight doesn't fit · pallets don't match")
    expect(evidenceText(evidence({ keys: [], weight: 'conflicts', pallets: 'unknown' }))).toBe("No PO, weight doesn't fit")
    expect(evidenceText(evidence({ keys: [], weight: 'unknown', pallets: 'unknown' }))).toBe('No PO, weight unknown')
  })

  it("shows the destination only from the order's own Ship To or notes", () => {
    // 9331, noted NSW, on a Chullora NSW consignment.
    expect(evidenceText(evidence({ destination: 'agrees', destination_from: 'notes' }))).toBe('No PO, weight fits · pallets ✓ · destination ✓')
    expect(evidenceText(evidence({ keys: ['po'], destination: 'agrees', destination_from: 'ship_to' }), false)).toBe('PO ✓ · weight ✓ · pallets ✓ · destination ✓')
    // Evidence stored before the source was recorded.
    expect(evidenceText(evidence({ destination: 'agrees' }))).toBe('No PO, weight fits · pallets ✓ · destination ✓')
    // 00009502: no state in its notes, so only Redgum's depot agrees, as it does for every Redgum order.
    expect(evidenceText(evidence({ destination: 'agrees', destination_from: 'depot' }))).toBe('No PO, weight fits · pallets ✓')
    // A head-office Ship To says nothing; notes naming another state do.
    expect(evidenceText(evidence({ destination: 'conflicts', destination_from: 'ship_to' }))).toBe('No PO, weight fits · pallets ✓')
    expect(evidenceText(evidence({ keys: ['po'], destination: 'conflicts', destination_from: 'notes' })))
      .toBe("PO ✓ · weight ✓ · pallets ✓ · destination doesn't match")
  })

  it('is empty with no evidence (a link a person made)', () => {
    expect(evidenceText(null)).toBe('')
    expect(evidenceText(null, false)).toBe('')
  })

  it('takes a capital only where it starts a line', () => {
    expect(evidenceText(evidence({ keys: ['draft'], pallets: 'unknown' }), false)).toBe('draft ✓ · weight ✓')
    expect(evidenceText(evidence({ keys: ['invoice'], weight: 'unknown', pallets: 'unknown' }), false)).toBe('invoice ✓')
    expect(evidenceText(evidence({ keys: ['po'] }), false)).toBe('PO ✓ · weight ✓ · pallets ✓')
    expect(evidenceText(evidence({ keys: [], pallets: 'unknown' }), false)).toBe('no PO, weight fits')
  })
})

// ---- the found line ------------------------------------------------------------------------

describe('foundText', () => {
  it('writes the found line in Melbourne time', () => {
    expect(foundText(cloverfield)).toBe('Found in Freight broker 1: MS70011354, Elizabeth Park SA, 1 pallet 190 kg, booked 24 Nov 11:29am')
  })

  it('cuts the time to the minute', () => {
    // The real Cloverfield consignment: created 00:28:09.603Z.
    expect(foundText({ ...cloverfield, created_at: '2026-11-24T00:28:09.603Z' })).toContain('booked 24 Nov 11:28am')
  })

  it('leaves out pallets or weight it does not know', () => {
    expect(foundText({ ...cloverfield, pallet_count: null })).toBe('Found in Freight broker 1: MS70011354, Elizabeth Park SA, 190 kg, booked 24 Nov 11:29am')
    expect(foundText({ ...cloverfield, weight_kg: null })).toBe('Found in Freight broker 1: MS70011354, Elizabeth Park SA, 1 pallet, booked 24 Nov 11:29am')
    expect(foundText({ ...cloverfield, pallet_count: null, weight_kg: null })).toBe('Found in Freight broker 1: MS70011354, Elizabeth Park SA, booked 24 Nov 11:29am')
    expect(foundText({ ...cloverfield, to_suburb: '', to_state: '' })).toBe('Found in Freight broker 1: MS70011354, 1 pallet 190 kg, booked 24 Nov 11:29am')
  })

  it('counts pallets, rounds the weight and reads winter time', () => {
    // 2 July 2026, 9:05am AEST (UTC+10).
    const acacia = consignment(70010358, { to_suburb: 'ACACIA RIDGE', to_state: 'QLD', pallet_count: 4, weight_kg: 2960.4, created_at: '2026-07-01T23:05:00Z' })
    expect(foundText(acacia)).toBe('Found in Freight broker 1: MS70010358, Acacia Ridge QLD, 4 pallets 2,960 kg, booked 2 Jul 9:05am')
  })

  it('writes the hour after midnight as 12am, and title-cases odd suburb names', () => {
    const c = consignment(1, { to_suburb: "O'HALLORAN HILL", to_state: 'SA', created_at: '2026-11-24T13:05:00Z', weight_kg: 140.6 })
    expect(foundText(c)).toBe("Found in Freight broker 1: MS1, O'Halloran Hill SA, 1 pallet 141 kg, booked 25 Nov 12:05am")
    expect(foundText(consignment(2, { to_suburb: 'BOX HILL-NORTH', to_state: 'VIC' }))).toContain('Box Hill-North VIC')
  })
})

describe('consignmentParts', () => {
  it("hands over the found line's place, load and booking time for other screens to lay out", () => {
    expect(consignmentParts(cloverfield)).toEqual({ place: 'Elizabeth Park SA', load: '1 pallet 190 kg', booked: '24 Nov 11:29am' })
    expect(consignmentParts({ ...cloverfield, to_suburb: '', to_state: '', pallet_count: null, weight_kg: null, created_at: 'x' }))
      .toEqual({ place: '', load: '', booked: '' })
  })
})

describe('pickedUpAt', () => {
  it('says when the goods left, in Melbourne time, and nothing while they have not', () => {
    expect(pickedUpAt(consignment(1, { left_at: '2026-11-24T03:15:42Z' }))).toBe('24 Nov 2:15pm')
    // 2 July 2026, 9:05am AEST (UTC+10).
    expect(pickedUpAt(consignment(1, { left_at: '2026-07-01T23:05:00Z' }))).toBe('2 Jul 9:05am')
    expect(pickedUpAt(consignment(1, { left_at: null }))).toBeNull()
    expect(pickedUpAt(consignment(1, { left_at: 'not a time' }))).toBeNull()
  })
})

// ---- marks ---------------------------------------------------------------------------------

describe('marksFor', () => {
  const eA = evidence({ keys: ['po'] })
  const eB = evidence({ weight: 'agrees', actual_kg: 141 })
  const eC = evidence({ weight: 'agrees', actual_kg: 150 })
  const suggest: Decision = {
    kind: 'mark', reason: 'suggest',
    candidates: [{ order_ref: 'A', evidence: eA }, { order_ref: 'B', evidence: eB }, { order_ref: 'C', evidence: eC }],
  }

  it('puts a mark on the first candidate not rejected for that order', () => {
    const c = marked(10, suggest)
    const d = data({ consignments: [c], links: [link(10, 'A', 'rejected')] })
    expect(marksFor('A', d)).toEqual([])
    expect(marksFor('C', d)).toEqual([])
    expect(marksFor('B', d)).toEqual([{
      consignment: c, reason: 'suggest', evidence: eB, others: [{ order_ref: 'C', evidence: eC }], linked: false,
    }])
    // Nothing rejected: the first candidate holds it, the rest are offered beside it.
    expect(marksFor('A', data({ consignments: [c] }))).toEqual([{
      consignment: c, reason: 'suggest', evidence: eA, others: suggest.candidates.slice(1), linked: false,
    }])
  })

  it('reads a rejection for this consignment only', () => {
    const c = marked(10, suggest)
    expect(marksFor('A', data({ consignments: [c], links: [link(99, 'A', 'rejected')] }))).toHaveLength(1)
  })

  it('shows a pair on both orders', () => {
    const pa = evidence({ weight: 'conflicts', order_pallets: 1, consignment_pallets: 2, pallets: 'conflicts' })
    const pb = evidence({ weight: 'conflicts', order_pallets: 1, consignment_pallets: 2, pallets: 'conflicts' })
    const pair: Decision = { kind: 'mark', reason: 'suggest', candidates: [{ order_ref: 'A', evidence: pa }, { order_ref: 'B', evidence: pb }], pair: ['A', 'B'] }
    const c = marked(20, pair, { pallet_count: 2, weight_kg: 300 })
    const d = data({ consignments: [c] })
    const [onA] = marksFor('A', d)
    const [onB] = marksFor('B', d)
    expect(onA).toMatchObject({ consignment: c, reason: 'suggest', pairWith: 'B', others: [], linked: false })
    expect(onB).toMatchObject({ consignment: c, reason: 'suggest', pairWith: 'A', others: [], linked: false })
    // The evidence is the two orders as one shipment: no key, the summed weight fits (R8), 1 + 1 pallets.
    expect(evidenceText(onA.evidence)).toBe('No PO, weight fits · pallets ✓')
    expect(onA.evidence).toMatchObject({ keys: [], weight: 'agrees', actual_kg: 300, order_pallets: 2, consignment_pallets: 2 })
    expect(marksFor('C', d)).toEqual([])
  })

  it('drops a pair when either order was rejected for it', () => {
    const pair: Decision = { kind: 'mark', reason: 'suggest', candidates: [{ order_ref: 'A', evidence: eA }, { order_ref: 'B', evidence: eB }], pair: ['A', 'B'] }
    const d = data({ consignments: [marked(20, pair)], links: [link(20, 'B', 'rejected')] })
    expect(marksFor('A', d)).toEqual([])
    expect(marksFor('B', d)).toEqual([])
  })

  it('marks a linked order, and says it is linked (R15)', () => {
    const delayed: Decision = { kind: 'mark', reason: 'delayed', candidates: [{ order_ref: 'A', evidence: eA }] }
    const c = consignment(30, { state: 'matched', delayed: true, decision: delayed })
    expect(marksFor('A', data({ consignments: [c], links: [link(30, 'A', 'auto', { applied: 'booked', evidence: eA })] }))).toEqual([{
      consignment: c, reason: 'delayed', evidence: eA, others: [], linked: true,
    }])
    // A confirmed link counts too; an already-sent one does not.
    expect(marksFor('A', data({ consignments: [c], links: [link(30, 'A', 'confirmed')] }))[0].linked).toBe(true)
    expect(marksFor('A', data({ consignments: [c], links: [link(30, 'A', 'already_sent')] }))[0].linked).toBe(false)
  })

  it('marks every order of a confirmed pair when the consignment is cancelled', () => {
    const cancelled: Decision = { kind: 'mark', reason: 'cancelled', candidates: [{ order_ref: 'A', evidence: eA }, { order_ref: 'B', evidence: eB }] }
    const c = consignment(40, { state: 'matched', cancelled: true, decision: cancelled })
    const d = data({ consignments: [c], links: [link(40, 'A', 'confirmed'), link(40, 'B', 'confirmed')] })
    expect(marksFor('A', d)).toEqual([{ consignment: c, reason: 'cancelled', evidence: eA, others: [], pairWith: 'B', linked: true }])
    expect(marksFor('B', d)).toEqual([{ consignment: c, reason: 'cancelled', evidence: eB, others: [], pairWith: 'A', linked: true }])
  })

  it("pairs the would-send marks of a confirmed pair, so one tap confirms both", () => {
    const would: Decision = { kind: 'mark', reason: 'would_move', action: 'send', candidates: [{ order_ref: 'A', evidence: eA }, { order_ref: 'B', evidence: eB }] }
    const c = consignment(41, { state: 'matched', left_at: '2026-11-24T22:10:00Z', decision: would })
    const d = data({ consignments: [c], links: [link(41, 'A', 'confirmed', { applied: 'booked' }), link(41, 'B', 'auto', { applied: 'booked', evidence: eB })] })
    expect(marksFor('A', d)).toEqual([{ consignment: c, reason: 'would_move', action: 'send', evidence: eA, others: [], pairWith: 'B', linked: true }])
    expect(marksFor('B', d)).toEqual([{ consignment: c, reason: 'would_move', action: 'send', evidence: eB, others: [], pairWith: 'A', linked: true }])
  })

  it('pairs a linked mark only with a partner that carries it too', () => {
    // B was sent out already: its link stays, but the mark names A alone.
    const would: Decision = { kind: 'mark', reason: 'would_move', action: 'send', candidates: [{ order_ref: 'A', evidence: eA }] }
    const c = consignment(42, { state: 'matched', left_at: '2026-11-24T22:10:00Z', decision: would })
    const d = data({ consignments: [c], links: [link(42, 'A', 'confirmed', { applied: 'booked' }), link(42, 'B', 'confirmed', { applied: 'sent' })] })
    const [onA] = marksFor('A', d)
    expect(onA.pairWith).toBeUndefined()
    expect(marksFor('B', d)).toEqual([])
  })

  it('carries the action of a would-be move', () => {
    const would: Decision = { kind: 'mark', reason: 'would_move', action: 'book', candidates: [{ order_ref: 'A', evidence: eA }] }
    expect(marksFor('A', data({ consignments: [marked(50, would)] }))[0]).toMatchObject({ reason: 'would_move', action: 'book', linked: false })
  })

  it('shows nothing for a consignment that is not a mark', () => {
    const d = data({ consignments: [consignment(60, { decision: { kind: 'move', order_ref: 'A', action: 'book', evidence: eA } }), consignment(61, { decision: null })] })
    expect(marksFor('A', d)).toEqual([])
  })
})

describe('markHeadline', () => {
  const mark = (over: Partial<OrderMark>): OrderMark => ({ consignment: cloverfield, reason: 'suggest', evidence: null, others: [], linked: false, ...over })
  it('words each mark as the screens show it', () => {
    expect(markHeadline(mark({ reason: 'suggest' }))).toBe(foundText(cloverfield))
    expect(markHeadline(mark({ reason: 'shared_key' }))).toBe(foundText(cloverfield))
    expect(markHeadline(mark({ reason: 'would_move', action: 'book' }))).toBe('Would book automatically')
    expect(markHeadline(mark({ reason: 'would_move', action: 'send' }))).toBe('Would send out automatically')
    expect(markHeadline(mark({ reason: 'would_move', action: 'book_and_send' }))).toBe('Would book and send out automatically')
    expect(markHeadline(mark({ reason: 'not_wrapped' }))).toBe('Booked in Freight broker 1 but not wrapped yet')
    expect(markHeadline(mark({ reason: 'delayed' }))).toBe('Delayed in Freight broker 1, not picked up yet')
    expect(markHeadline(mark({ reason: 'cancelled' }))).toBe('Freight broker 1 consignment cancelled')
  })
})

describe('offers (R15)', () => {
  const mark = (over: Partial<OrderMark>): OrderMark => ({ consignment: cloverfield, reason: 'suggest', evidence: null, others: [], linked: false, ...over })
  it("offers \"It's this order\" for suggestions and would-be moves only", () => {
    expect(offers(mark({ reason: 'suggest' }))).toEqual({ confirm: true, reject: true })
    expect(offers(mark({ reason: 'shared_key' }))).toEqual({ confirm: true, reject: true })
    expect(offers(mark({ reason: 'would_move', action: 'book' }))).toEqual({ confirm: true, reject: true })
    expect(offers(mark({ reason: 'not_wrapped' }))).toEqual({ confirm: false, reject: true })
  })
  it('never offers "Not it" on a linked mark', () => {
    expect(offers(mark({ reason: 'would_move', action: 'send', linked: true }))).toEqual({ confirm: true, reject: false })
    expect(offers(mark({ reason: 'delayed', linked: true }))).toEqual({ confirm: false, reject: false })
    expect(offers(mark({ reason: 'cancelled', linked: true }))).toEqual({ confirm: false, reject: false })
  })
})

// ---- the automatic line --------------------------------------------------------------------

describe('autoLineFor', () => {
  const valeStreet = consignment(70011874)
  const auto = link(70011874, '9336-id', 'auto', { applied: 'booked', evidence: evidence({ keys: ['po'] }) })

  it('writes the automatic line from the link', () => {
    const d = data({ consignments: [valeStreet], links: [auto] })
    expect(autoLineFor('9336-id', d)).toBe('Booked automatically from Freight broker 1 MS70011874 · PO ✓ · weight ✓ · pallets ✓')
  })

  it('keeps the checks lower case in the middle of the line', () => {
    const draft = { ...auto, evidence: evidence({ keys: ['draft'], pallets: 'unknown' }) }
    expect(autoLineFor('9336-id', data({ consignments: [valeStreet], links: [draft] })))
      .toBe('Booked automatically from Freight broker 1 MS70011874 · draft ✓ · weight ✓')
    const invoice = { ...auto, evidence: evidence({ keys: ['invoice', 'po'] }) }
    expect(autoLineFor('9336-id', data({ consignments: [valeStreet], links: [invoice] })))
      .toBe('Booked automatically from Freight broker 1 MS70011874 · PO ✓ · invoice ✓ · weight ✓ · pallets ✓')
  })

  it('has no line for an order the sync did not book', () => {
    expect(autoLineFor('9337-id', data({ consignments: [valeStreet], links: [auto] }))).toBeNull()
    // Confirmed by a person.
    expect(autoLineFor('9336-id', data({ consignments: [valeStreet], links: [{ ...auto, kind: 'confirmed', evidence: null }] }))).toBeNull()
    // Un-booked: the automatic link became a rejection, and keeps what it had applied.
    expect(autoLineFor('9336-id', data({ consignments: [valeStreet], links: [{ ...auto, kind: 'rejected' }] }))).toBeNull()
    // A consignment older than the query's window is not loaded.
    expect(autoLineFor('9336-id', data({ links: [auto] }))).toBeNull()
  })
})

// ---- the not-matched list ------------------------------------------------------------------

describe('unmatchedRecent', () => {
  it('lists unmatched consignments from the last 7 days only', () => {
    const fresh = consignment(1, { state: 'unmatched', decision: { kind: 'unmatched' }, created_at: ago(6 * DAY) })
    const newest = consignment(2, { state: 'unmatched', decision: { kind: 'unmatched' }, created_at: ago(1 * DAY) })
    const old = consignment(3, { state: 'unmatched', decision: { kind: 'unmatched' }, created_at: ago(8 * DAY) })
    const suggested = consignment(4, { state: 'suggested', created_at: ago(1 * DAY) })
    const dismissed = consignment(5, { state: 'dismissed', created_at: ago(1 * DAY) })
    expect(unmatchedRecent(data({ consignments: [fresh, old, suggested, newest, dismissed] }), NOW)).toEqual([newest, fresh])
  })
})

describe('attachChoices', () => {
  // An open order as the order screens load it. Vale Street's consignment (MS70011874-style): PO PO-55120,
  // Grange Hotel SA 5033, 1 pallet, 140 kg, so an order of 120 kg of goods is expected at 140 kg.
  const order = (id: string, customer_name: string, over: Partial<Order> = {}): Order => ({
    id, customer_name, invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status: 'wrapped', allocate_on: true, no_pallet: false,
    lines: [], weight_kg: 120, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null, ...over,
  })
  const valeStreet = consignment(70011874, { state: 'unmatched', decision: { kind: 'unmatched' } })
  const ids = (orders: Order[]) => attachChoices(valeStreet, orders).map((o) => o.id)

  it('ranks as the sync does: a key holder, then same customer or place, then the closest weight', () => {
    const closest = order('closest', 'Lantern Bay Motel', { weight_kg: 115 })
    const sameName = order('same-name', 'Vale Street Distributors', { weight_kg: 300, status: 'booked' })
    const samePlace = order('same-place', 'Zed Cleaning', { weight_kg: 400, ship_to: { name: '', street: '', suburb: 'Grange', state: 'SA', postcode: '5033' } })
    const keyHolder = order('key', 'Acme', { weight_kg: 600, purchase_order: 'PO-55120' })
    const far = order('far', 'Kleen', { weight_kg: 500 })
    expect(ids([far, closest, samePlace, sameName, keyHolder])).toEqual(['key', 'same-name', 'same-place', 'closest', 'far'])
  })

  it("reads the order's draft id and saved pallets the way the sync does, then puts the older order first", () => {
    const freight = (draft_id: number | null, pallets: number) =>
      ({ pallets: Array.from({ length: pallets }, () => ({})), broker1_draft: draft_id == null ? null : { draft_id } }) as unknown as SavedFreight
    const drafted = order('drafted', 'Kleen', { weight_kg: 900, freight: freight(5551, 3) })
    // Same weight gap; the saved quote's pallet count agrees with the consignment's for one of them.
    const onePallet = order('one-pallet', 'Lantern Bay Motel', { freight: freight(null, 1), created_at: '2026-11-22T00:00:00Z' })
    const noQuote = order('no-quote', 'Lantern Bay Motel', { created_at: '2026-11-21T00:00:00Z' })
    const older = order('older', 'Lantern Bay Motel', { created_at: '2026-11-19T00:00:00Z' })
    const drafting = { ...valeStreet, pending_ids: [5551] }
    expect(attachChoices(drafting, [noQuote, onePallet, older, drafted]).map((o) => o.id))
      .toEqual(['drafted', 'one-pallet', 'older', 'no-quote'])
    // Without the draft id it is just a far heavier order.
    expect(ids([drafted, older])).toEqual(['older', 'drafted'])
  })
})

// ---- the health line -----------------------------------------------------------------------

describe('health', () => {
  const runs = (lastRunAgo: number | null, lastGoodAgo: number | null, now = NOW) => data({
    lastRun: lastRunAgo == null ? null : { started_at: ago(lastRunAgo, now), ok: lastRunAgo === lastGoodAgo },
    lastGoodRun: lastGoodAgo == null ? null : ago(lastGoodAgo, now),
  })

  it('warns after 30 minutes without a good run in business hours, not at night', () => {
    expect(health(runs(5 * MIN, 5 * MIN), NOW)).toEqual({ text: 'Freight broker 1 last checked 12:55pm', warning: false })
    expect(health(runs(5 * MIN, 29 * MIN), NOW)).toEqual({ text: 'Freight broker 1 last checked 12:55pm', warning: false })
    // The warning says when the last good check was, not when the latest (failed) one started.
    expect(health(runs(5 * MIN, 31 * MIN), NOW)).toEqual({ text: 'Freight broker 1 not checked successfully since 12:29pm', warning: true })
    // Wednesday 10pm: nothing good for three hours, and no warning.
    const night = new Date('2026-11-25T11:00:00Z')
    expect(health(runs(3 * 60 * MIN, 3 * 60 * MIN, night), night)).toEqual({ text: 'Freight broker 1 last checked 7:00pm', warning: false })
    // Saturday 1pm.
    const saturday = new Date('2026-11-28T02:00:00Z')
    expect(health(runs(3 * 60 * MIN, 3 * 60 * MIN, saturday), saturday).warning).toBe(false)
  })

  it('counts only the time since business hours opened', () => {
    // Thursday 6:20am: the last good run was the 5am one, but business hours are only 20 minutes old.
    const early = new Date('2026-11-25T19:20:00Z')
    expect(health(runs(80 * MIN, 80 * MIN, early), early)).toEqual({ text: 'Freight broker 1 last checked 5:00am', warning: false })
    const later = new Date('2026-11-25T19:31:00Z')
    expect(health(runs(91 * MIN, 91 * MIN, later), later).warning).toBe(true)
  })

  it('opens at 6am in winter too', () => {
    // Wednesday 1 July 2026, AEST (UTC+10): 6:29am, then 6:31am.
    expect(health(runs(null, null, new Date('2026-06-30T20:29:00Z')), new Date('2026-06-30T20:29:00Z')).warning).toBe(false)
    expect(health(runs(null, null, new Date('2026-06-30T20:31:00Z')), new Date('2026-06-30T20:31:00Z')).warning).toBe(true)
  })

  it('says when it has never checked', () => {
    expect(health(runs(null, null), NOW)).toEqual({ text: 'Freight broker 1 not checked yet', warning: true })
    const night = new Date('2026-11-25T11:00:00Z')
    expect(health(runs(null, null, night), night)).toEqual({ text: 'Freight broker 1 not checked yet', warning: false })
  })

  it('names the day when the last check was not today', () => {
    // Last good check Tuesday 24 November, 2:35pm; it is Wednesday 1pm.
    const d = data({ lastRun: { started_at: '2026-11-24T03:35:00Z', ok: false }, lastGoodRun: '2026-11-24T03:35:00Z' })
    expect(health(d, NOW)).toEqual({ text: 'Freight broker 1 not checked successfully since 24 Nov 2:35pm', warning: true })
    // Thursday 12:02am: the 11pm run was yesterday, and at night nothing warns.
    const midnight = new Date('2026-11-25T13:02:00Z')
    expect(health(runs(62 * MIN, 62 * MIN, midnight), midnight)).toEqual({ text: 'Freight broker 1 last checked 25 Nov 11:00pm', warning: false })
  })

  it('when it warns, says the last good check, or that none has succeeded', () => {
    // The 12:55pm run failed; the 12:15pm one was the last to succeed.
    expect(health(runs(5 * MIN, 45 * MIN), NOW)).toEqual({ text: 'Freight broker 1 not checked successfully since 12:15pm', warning: true })
    // Runs, but none good in the 30 days the history keeps.
    expect(health(runs(5 * MIN, null), NOW)).toEqual({ text: 'Freight broker 1 not checked successfully yet', warning: true })
    // At night the same runs read as an ordinary line.
    const night = new Date('2026-11-25T11:00:00Z')
    expect(health(runs(5 * MIN, null, night), night)).toEqual({ text: 'Freight broker 1 last checked 9:55pm', warning: false })
  })

  it('reads a run still going from its start', () => {
    const d = data({ lastRun: { started_at: ago(1 * MIN), ok: null }, lastGoodRun: ago(6 * MIN) })
    expect(health(d, NOW)).toEqual({ text: 'Freight broker 1 last checked 12:59pm', warning: false })
  })
})

// ---- the hooks -----------------------------------------------------------------------------

describe('useFreightSync', () => {
  beforeEach(() => {
    queryClient.clear()
    queries.length = 0
    channelOn.mockClear()
  })

  it('reads the consignments of the last 14 days, their links and the runs', async () => {
    const decision: Decision = { kind: 'unmatched' }
    const { created_at, ...rest } = consignment(70011874, { state: 'unmatched', decision })
    const auto = { carrier: 'broker1', carrier_id: 70011874, order_ref: '9336-id', kind: 'auto', applied: 'booked', evidence: evidence({ keys: ['po'] }) }
    tables.freight_consignments = () => ({
      data: [{ ...rest, weight_kg: '140', created_at_carrier: created_at, freight_consignment_links: [auto] }],
      error: null,
    })
    tables.freight_sync_runs = (ops) => ops.some(([m, a]) => m === 'eq' && a[0] === 'ok' && a[1] === true)
      ? { data: [{ started_at: '2026-11-25T01:50:00+00:00' }], error: null }
      : { data: [{ started_at: '2026-11-25T01:55:00+00:00', ok: false }], error: null }

    const before = Date.now()
    const { result } = renderHook(() => useFreightSync(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())

    expect(result.current.data).toEqual({
      consignments: [{ ...rest, created_at, weight_kg: 140 }],
      links: [auto],
      lastRun: { started_at: '2026-11-25T01:55:00+00:00', ok: false },
      lastGoodRun: '2026-11-25T01:50:00+00:00',
    })
    // Booked in the last 14 days, or carrying a mark however old (the sync follows linked consignments past 14 days).
    const read = queries.find((q) => q.table === 'freight_consignments')!
    const filters = read.ops.filter(([m]) => m === 'or' || m === 'gte' || m === 'eq')
    expect(filters).toHaveLength(1)
    const [, [filter]] = filters[0]
    const match = /^created_at_carrier\.gte\."([^"]+)",decision->>kind\.eq\.mark$/.exec(filter as string)
    expect(match).not.toBeNull()
    const sinceMs = Date.parse(match![1])
    expect(before - sinceMs).toBeGreaterThanOrEqual(14 * DAY - 1000)
    expect(before - sinceMs).toBeLessThanOrEqual(14 * DAY + 1000)
    // Production also keeps this live on all three tables; the demo has nobody else to hear from (see realtime.ts).
  })

  it('keeps an old consignment that carries a mark, and its links', async () => {
    // Booked 20 days ago and linked to a Booked order; Freight broker 1 has since cancelled it.
    const cancelled: Decision = { kind: 'mark', reason: 'cancelled', candidates: [{ order_ref: 'A', evidence: evidence({ keys: ['po'] }) }] }
    const stored = consignment(70, { state: 'matched', cancelled: true, decision: cancelled, created_at: ago(20 * DAY, new Date()) })
    const { created_at, ...rest } = stored
    const confirmed = { carrier: 'broker1', carrier_id: 70, order_ref: 'A', kind: 'confirmed', applied: 'booked', evidence: null }
    tables.freight_consignments = () => ({ data: [{ ...rest, created_at_carrier: created_at, freight_consignment_links: [confirmed] }], error: null })
    tables.freight_sync_runs = () => ({ data: [], error: null })
    const { result } = renderHook(() => useFreightSync(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(marksFor('A', result.current.data!)).toEqual([{
      consignment: stored, reason: 'cancelled', evidence: cancelled.candidates[0].evidence, others: [], linked: true,
    }])
  })

  it('has no runs before the first one', async () => {
    tables.freight_consignments = () => ({ data: [], error: null })
    tables.freight_sync_runs = () => ({ data: [], error: null })
    const { result } = renderHook(() => useFreightSync(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data).toEqual({ consignments: [], links: [], lastRun: null, lastGoodRun: null })
  })

  it('fails when a read fails', async () => {
    tables.freight_consignments = () => ({ data: null, error: new Error('permission denied') })
    tables.freight_sync_runs = () => ({ data: [], error: null })
    const { result } = renderHook(() => useFreightSync(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 })
  })
})

describe('the action hooks', () => {
  let invalidate: MockInstance<typeof queryClient.invalidateQueries>
  beforeEach(() => {
    rpcMock.mockReset().mockResolvedValue({ data: { ok: true }, error: null })
    invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  })
  afterEach(() => { invalidate.mockRestore() })
  const invalidated = () => invalidate.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey)
  const key = { carrier: 'broker1' as const, carrier_id: 70011354 }

  it("confirms one order, or both of a pair, and refreshes", async () => {
    const { result } = renderHook(() => useConfirmConsignment(), { wrapper })
    await expect(result.current.mutateAsync({ consignment: key, orderIds: ['A', 'B'] })).resolves.toEqual({ ok: true })
    expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { p_carrier: 'broker1', p_carrier_id: 70011354, p_orders: ['A', 'B'] })
    expect(invalidated()).toEqual(expect.arrayContaining([['freight-sync'], ['orders']]))
  })

  it('rejects one order and refreshes', async () => {
    const { result } = renderHook(() => useRejectConsignment(), { wrapper })
    await result.current.mutateAsync({ consignment: key, orderId: 'A' })
    expect(rpcMock).toHaveBeenCalledWith('reject_consignment', { p_carrier: 'broker1', p_carrier_id: 70011354, p_order: 'A' })
    expect(invalidated()).toEqual(expect.arrayContaining([['freight-sync'], ['orders']]))
  })

  it('dismisses a consignment and refreshes', async () => {
    const { result } = renderHook(() => useDismissConsignment(), { wrapper })
    await result.current.mutateAsync({ consignment: key })
    expect(rpcMock).toHaveBeenCalledWith('dismiss_consignment', { p_carrier: 'broker1', p_carrier_id: 70011354 })
    expect(invalidated()).toEqual(expect.arrayContaining([['freight-sync'], ['orders']]))
  })

  it("hands back the database's refusal for the screen to word", async () => {
    rpcMock.mockResolvedValue({ data: { ok: false, error_code: 'BAD_STATE' }, error: null })
    const { result } = renderHook(() => useRejectConsignment(), { wrapper })
    await expect(result.current.mutateAsync({ consignment: key, orderId: 'A' })).resolves.toEqual({ ok: false, error_code: 'BAD_STATE' })
  })
})

describe('useCheckNow', () => {
  let invalidate: MockInstance<typeof queryClient.invalidateQueries>
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok-1' } } })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
    invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); invalidate.mockRestore() })
  const reply = (status: number, body: unknown) => {
    const f = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const check = async () => {
    const { result } = renderHook(() => useCheckNow(), { wrapper })
    return result.current.mutateAsync()
  }

  const COUNTS = { seen: 4, details: 2, moved: 1, marked: 2, unmatched: 1, already_sent: 0, ignored: 0, refused: 0 }

  it('runs the sync under the session token, then refreshes', async () => {
    const f = reply(200, { status: 'done', counts: COUNTS })
    await expect(check()).resolves.toEqual({ status: 'done', counts: COUNTS })
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://p.example/functions/v1/freight-sync')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer tok-1')
    expect(invalidate.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey)).toEqual(expect.arrayContaining([['freight-sync']]))
  })

  it('is not an error when a run is already going', async () => {
    reply(200, { status: 'busy' })
    await expect(check()).resolves.toEqual({ status: 'busy' })
  })

  it('leaves out counts it cannot read', async () => {
    reply(200, { status: 'done', counts: { seen: '4' } })
    await expect(check()).resolves.toEqual({ status: 'done' })
    reply(200, { status: 'done' })
    await expect(check()).resolves.toEqual({ status: 'done' })
  })

  it('throws a message the screen can show when the run fails', async () => {
    reply(200, { status: 'failed', error: 'Freight broker 1 500' })
    await expect(check()).rejects.toThrow("Couldn't check Freight broker 1. Try again.")
    reply(500, { status: 'failed', error: 'SYNC_FAILED' })
    await expect(check()).rejects.toThrow("Couldn't check Freight broker 1. Try again.")
    reply(503, { error: 'NOT_CONFIGURED' })
    await expect(check()).rejects.toThrow("Freight broker 1 checking isn't set up yet.")
    reply(401, { error: 'UNAUTHORIZED' })
    await expect(check()).rejects.toThrow('Your session has ended. Sign in again.')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(check()).rejects.toThrow("Couldn't reach Freight broker 1. Try again.")
  })

  it('does not call without a session', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    const f = reply(200, { status: 'done' })
    await expect(check()).rejects.toThrow('Your session has ended. Sign in again.')
    expect(f).not.toHaveBeenCalled()
  })
})
