import { describe, expect, it } from 'vitest'
import { bookedTag, bookingPrefill, missedPickup, pickupLabel } from './booking'
import type { Order, SavedFreight } from './orders'
import type { StoredConsignment, SyncData } from './freightSync'

const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1', customer_name: 'Vale Street', invoice_number: '9336', notes: null, created_at: '2026-11-20T00:00:00Z',
  status: 'wrapped', allocate_on: true, no_pallet: false, lines: [], weight_kg: 100, freight: null, ship_to: null,
  purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null, ...over,
})
const freight = (over: Partial<SavedFreight>): SavedFreight => ({ destination: null, pallets: [], measured: false, extras: [], ...over })
const consignment = (carrier_id: number, over: Partial<StoredConsignment> = {}): StoredConsignment => ({
  carrier: 'broker1', carrier_id, number: `MS${carrier_id}`, carrier_consignment_id: null, ref1: '', ref2: '', ref3: '',
  to_name: '', to_suburb: '', to_postcode: '', to_state: '', created_at: '2026-11-24T00:00:00Z', status_id: 3,
  status_name: 'Manifested', status_at: null, left_at: null, delayed: false, cancelled: false, delivered: false, pallet_count: 1,
  weight_kg: 100, pending_ids: [], is_test: false, carrier_name: 'Carrier B', state: 'suggested',
  decision: { kind: 'mark', reason: 'would_move', action: 'book', candidates: [{ order_ref: 'o1', evidence: null as never }] },
  ...over,
})
const sync = (consignments: StoredConsignment[], links: SyncData['links'] = []): SyncData =>
  ({ consignments, links, lastRun: null, lastGoodRun: null })

describe('bookingPrefill', () => {
  it('is empty when nothing knows who is collecting', () => {
    expect(bookingPrefill(order())).toEqual({ freightCompany: null, carrier: '' })
    expect(bookingPrefill(order(), sync([]))).toEqual({ freightCompany: null, carrier: '' })
  })

  it('takes Freight broker 1 and the courier from a Freight broker 1 draft', () => {
    const o = order({ freight: freight({ broker1_draft: { draft_id: 1, courier: 'Carrier A', created_at: '2026-11-24T01:00:00Z' } }) })
    expect(bookingPrefill(o)).toEqual({ freightCompany: 'Freight broker 1', carrier: 'Carrier A' })
  })

  it('takes Freight broker 2 and the courier from a Freight broker 2 job', () => {
    const o = order({ freight: freight({ broker2_job: { job_id: 7, courier: 'Hi-Trans' } }) })
    expect(bookingPrefill(o)).toEqual({ freightCompany: 'Freight broker 2', carrier: 'Hi-Trans' })
  })

  it('takes the newer of a draft and a job', () => {
    const both = (draftAt: string, jobAt: string) => order({ freight: freight({
      broker1_draft: { draft_id: 1, courier: 'Carrier A', created_at: draftAt },
      broker2_job: { job_id: 7, courier: 'Hi-Trans', created_at: jobAt },
    }) })
    expect(bookingPrefill(both('2026-11-24T01:00:00Z', '2026-11-24T02:00:00Z')).freightCompany).toBe('Freight broker 2')
    expect(bookingPrefill(both('2026-11-24T03:00:00Z', '2026-11-24T02:00:00Z')).freightCompany).toBe('Freight broker 1')
  })

  it('takes Freight broker 1 and the Carrier from a consignment the sync has marked for this Order, over a draft', () => {
    const o = order({ freight: freight({ broker1_draft: { draft_id: 1, courier: 'Carrier A' } }) })
    expect(bookingPrefill(o, sync([consignment(1)]))).toEqual({ freightCompany: 'Freight broker 1', carrier: 'Carrier B' })
  })

  it('takes a consignment linked to this Order', () => {
    const linked = consignment(2, { state: 'matched', decision: { kind: 'none' }, carrier_name: 'Carrier G' })
    const links = [{ carrier: 'broker1' as const, carrier_id: 2, order_ref: 'o1', kind: 'confirmed' as const, applied: null, evidence: null }]
    expect(bookingPrefill(order(), sync([linked], links))).toEqual({ freightCompany: 'Freight broker 1', carrier: 'Carrier G' })
  })

  it("ignores a cancelled consignment, and one marked for another Order", () => {
    expect(bookingPrefill(order(), sync([consignment(3, { cancelled: true })]))).toEqual({ freightCompany: null, carrier: '' })
    const elsewhere = consignment(4, { decision: { kind: 'mark', reason: 'suggest', candidates: [{ order_ref: 'o2', evidence: null as never }] } })
    expect(bookingPrefill(order(), sync([elsewhere]))).toEqual({ freightCompany: null, carrier: '' })
  })

  it('says Freight broker 1 with no Carrier when the consignment has no Carrier name', () => {
    expect(bookingPrefill(order(), sync([consignment(5, { carrier_name: null })]))).toEqual({ freightCompany: 'Freight broker 1', carrier: '' })
  })
})

describe('bookedTag', () => {
  it('names the Freight company and Carrier of a Booked Order', () => {
    expect(bookedTag(order({ status: 'booked', freight_company: 'Freight broker 1', carrier: 'Carrier A' }))).toBe('Booked · Freight broker 1 · Carrier A')
    expect(bookedTag(order({ status: 'booked', freight_company: 'Our driver' }))).toBe('Booked · Our driver')
  })

  it('is null with no Freight company known, or for an Order not Booked', () => {
    expect(bookedTag(order({ status: 'booked', carrier: 'Carrier A' }))).toBeNull()
    expect(bookedTag(order({ status: 'wrapped', freight_company: 'Freight broker 1' }))).toBeNull()
  })
})

describe('pickupLabel', () => {
  it("reads the booking's pickup, then the draft's or the job's", () => {
    expect(pickupLabel(order({ freight: freight({ booking: { pickup_at: '2026-12-01T09:00' } }) }))).toBe('Pickup Tue 1 Dec 9:00am')
    expect(pickupLabel(order({ freight: freight({ broker1_draft: { draft_id: 1, pickup_at: '2026-12-02T13:30' } }) }))).toBe('Pickup Wed 2 Dec 1:30pm')
    expect(pickupLabel(order({ freight: freight({ broker2_job: { job_id: 1, pickup_at: '2026-12-03T00:15' } }) }))).toBe('Pickup Thu 3 Dec 12:15am')
  })

  it('is null when no pickup is planned, or it is not a time', () => {
    expect(pickupLabel(order())).toBeNull()
    expect(pickupLabel(order({ freight: freight({ booking: { pickup_at: 'soon' } }) }))).toBeNull()
  })
})

// Ticket #16: a Booked Order is highlighted from the Melbourne day after its
// planned pickup while the sync has seen no pickup on its consignment.
describe('missedPickup', () => {
  const booked = (pickup_at = '2026-11-26T09:00') =>
    order({ status: 'booked', freight_company: 'Freight broker 1', freight: freight({ booking: { pickup_at } }) })
  const link = (carrier_id: number, kind: SyncData['links'][number]['kind'] = 'auto') =>
    ({ carrier: 'broker1' as const, carrier_id, order_ref: 'o1', kind, applied: 'booked' as const, evidence: null })
  const LEFT = { status_id: 15, status_name: 'Picked Up', left_at: '2026-11-25T22:30:00Z' }
  // Melbourne is UTC+11 in summer: 13:00Z on the 26th is midnight starting Friday 27th.
  const lastThing26th = new Date('2026-11-26T12:59:00Z')
  const firstThing27th = new Date('2026-11-26T13:00:00Z')

  it('is false on the pickup day itself and true from the next Melbourne day, with no pickup seen', () => {
    expect(missedPickup(booked(), sync([]), lastThing26th)).toBe(false)
    expect(missedPickup(booked(), sync([]), firstThing27th)).toBe(true)
  })

  it("reads the planned pickup from where the card's line does: the booking, else the draft or the job", () => {
    const draft = order({ status: 'booked', freight: freight({ broker1_draft: { draft_id: 1, pickup_at: '2026-11-26T13:30' } }) })
    const job = order({ status: 'booked', freight: freight({ broker2_job: { job_id: 1, pickup_at: '2026-11-26T08:00' } }) })
    expect(missedPickup(draft, sync([]), firstThing27th)).toBe(true)
    expect(missedPickup(job, sync([]), firstThing27th)).toBe(true)
  })

  it('is false once a consignment linked to the Order has been picked up', () => {
    expect(missedPickup(booked(), sync([consignment(1, LEFT)], [link(1)]), firstThing27th)).toBe(false)
    expect(missedPickup(booked(), sync([consignment(1, LEFT)], [link(1, 'confirmed')]), firstThing27th)).toBe(false)
  })

  it('still highlights when the linked consignment has not left, or the picked-up one is not this Order\'s', () => {
    expect(missedPickup(booked(), sync([consignment(1)], [link(1)]), firstThing27th)).toBe(true)
    // "Not it", a mark that only suggests, and a cancelled one are no pickup of this Order.
    expect(missedPickup(booked(), sync([consignment(1, LEFT)], [link(1, 'rejected')]), firstThing27th)).toBe(true)
    expect(missedPickup(booked(), sync([consignment(1, LEFT)]), firstThing27th)).toBe(true)
    expect(missedPickup(booked(), sync([consignment(1, { ...LEFT, cancelled: true })], [link(1)]), firstThing27th)).toBe(true)
  })

  it('is false with no planned pickup, one that is not a time, or an Order that is not Booked', () => {
    expect(missedPickup(order({ status: 'booked' }), sync([]), firstThing27th)).toBe(false)
    expect(missedPickup(booked('soon'), sync([]), firstThing27th)).toBe(false)
    expect(missedPickup({ ...booked(), status: 'wrapped' }, sync([]), firstThing27th)).toBe(false)
  })
})
