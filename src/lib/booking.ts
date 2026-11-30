// Who is collecting a Booked Order (migration 0070): the Freight company it is
// booked through and the Carrier that actually collects. The Booked popup
// starts from what the app already knows, the Orders page tags a Booked Order
// with them, and the Freight page's Booked cards add the planned pickup.

import type { Order } from './orders'
import { marksFor, type StoredConsignment, type SyncData } from './freightSync'

export const FREIGHT_COMPANIES = ['Freight broker 1', 'Freight broker 2', 'Freight broker 3', 'Post', 'Our driver', 'Other'] as const
export type FreightCompany = typeof FREIGHT_COMPANIES[number]
/** By hand (the Booked button, or "It's this order"), by the Freight broker 1 sync, or from the notes (0072). */
export type BookedVia = 'manual' | 'sync' | 'auto'
export const CARRIER_MAX = 100

export type BookingPrefill = { freightCompany: FreightCompany | null; carrier: string }

const time = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isNaN(t) ? -Infinity : t
}

const sameConsignment = (l: SyncData['links'][number], c: StoredConsignment) => l.carrier === c.carrier && l.carrier_id === c.carrier_id

/**
 * The Freight broker 1 consignment the sync ties to this Order: one linked to it, or
 * one whose mark sits on its card. A cancelled one is no booking. The newest
 * when there are several.
 */
function syncConsignment(order: Order, sync: SyncData): StoredConsignment | null {
  const linked = sync.consignments.filter((c) => sync.links.some((l) =>
    sameConsignment(l, c) && l.order_ref === order.id && (l.kind === 'auto' || l.kind === 'confirmed')))
  const marked = marksFor(order.id, sync).map((m) => m.consignment)
  return [...linked, ...marked].filter((c) => !c.cancelled)
    .sort((a, b) => time(b.created_at) - time(a.created_at))[0] ?? null
}

/**
 * What the Booked popup starts with. The sync's consignment is a booking
 * Freight broker 1 has already made, so it wins; otherwise the newer of a Freight broker 1
 * draft and a Freight broker 2 job, each made from a quote with its courier. A quote
 * alone is never saved, so it is known only through the draft or job made
 * from it. Empty when nothing knows.
 */
export function bookingPrefill(order: Order, sync?: SyncData): BookingPrefill {
  const c = sync ? syncConsignment(order, sync) : null
  if (c) return { freightCompany: 'Freight broker 1', carrier: c.carrier_name ?? '' }
  const draft = order.freight?.broker1_draft
  const job = order.freight?.broker2_job
  if (draft && (!job || time(draft.created_at) >= time(job.created_at))) return { freightCompany: 'Freight broker 1', carrier: draft.courier ?? '' }
  if (job) return { freightCompany: 'Freight broker 2', carrier: job.courier ?? '' }
  return { freightCompany: null, carrier: '' }
}

/** "Booked · Freight broker 1 · Carrier A" or "Booked · Our driver"; null unless Booked with a Freight company known. */
export function bookedTag(order: Order): string | null {
  if (order.status !== 'booked' || !order.freight_company) return null
  return ['Booked', order.freight_company, order.carrier].filter(Boolean).join(' · ')
}

/** Whether the Order is Booked because its notes named one of our staff taking it (0072). */
export const isAutoBooked = (order: Order) => order.status === 'booked' && order.booked_via === 'auto'

/** "Freight broker 1 · Carrier A", the Booked card's line; null with no Freight company known. */
export function bookedWith(order: Order): string | null {
  if (!order.freight_company) return null
  return [order.freight_company, order.carrier].filter(Boolean).join(' · ')
}

/**
 * "Was booked with Freight broker 1 · Carrier A · MS123, cancel and rebook": the Rebook
 * warning on an Order moved back after it was Booked; null with none open.
 */
export function rebookTag(order: Order): string | null {
  const w = order.rebook_warning
  if (!w) return null
  const booking = [w.freight_company, w.carrier, w.consignment].filter(Boolean).join(' · ')
  return booking ? `Was booked with ${booking}, cancel and rebook` : 'Was booked, cancel and rebook'
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

type WallClock = { y: number; mo: number; d: number; h: number; mi: number }

/**
 * The planned pickup, from the booking details, else the Freight broker 1 draft or
 * Freight broker 2 job. Each is Melbourne wall-clock time ("YYYY-MM-DDTHH:MM"), so it
 * is read as written, never converted. Null when none is planned or it is not
 * a real time.
 */
function plannedPickup(order: Order): WallClock | null {
  const f = order.freight
  const at = f?.booking?.pickup_at ?? f?.broker1_draft?.pickup_at ?? f?.broker2_job?.pickup_at
  const m = at ? WALL_CLOCK.exec(at) : null
  if (!m) return null
  const [y, mo, d, h, mi] = m.slice(1).map(Number)
  const day = new Date(Date.UTC(y, mo - 1, d))
  if (day.getUTCMonth() !== mo - 1 || h > 23 || mi > 59) return null
  return { y, mo, d, h, mi }
}

/** "Pickup Tue 1 Dec 9:00am": the planned pickup, when one is known. */
export function pickupLabel(order: Order): string | null {
  const p = plannedPickup(order)
  if (!p) return null
  const { y, mo, d, h, mi } = p
  const weekday = DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]
  return `Pickup ${weekday} ${d} ${MONTHS[mo - 1]} ${h % 12 || 12}:${String(mi).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`
}

/**
 * A missed pickup: a Booked Order whose planned pickup day has passed in
 * Melbourne (so from the next day on) while the Freight broker 1 sync has seen no
 * pickup, that is no consignment linked to it (auto or confirmed, not
 * cancelled) has left. The Freight page's Booked tab highlights it.
 */
export function missedPickup(order: Order, sync: SyncData, now: Date = new Date()): boolean {
  if (order.status !== 'booked') return false
  const p = plannedPickup(order)
  if (!p) return false
  const pickupDay = `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
  if (today <= pickupDay) return false
  const seen = sync.consignments.some((c) => c.left_at && !c.cancelled && sync.links.some((l) =>
    sameConsignment(l, c) && l.order_ref === order.id && (l.kind === 'auto' || l.kind === 'confirmed')))
  return !seen
}
