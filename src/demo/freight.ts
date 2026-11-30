/**
 * Freight, as the demo runs it.
 *
 * Two halves. The RPCs — booking, pallets, the saved quote, the Freight broker 1
 * booking sync's answers, Out for delivery — are hand-ported from the SQL like
 * everything in rpc.ts, error codes and all.
 *
 * The other half stands in for two Edge Functions. In production `freight`
 * asks two freight brokers for live prices, reads the address book and makes
 * drafts and jobs with them, and `freight-sync` reads the consignments that
 * changed at Freight broker 1 and matches them to orders. The demo has no
 * brokers to ask, so prices come from a rate card below and the sync matches
 * only what this visitor made: create a Freight broker 1 draft, press Check now,
 * and the order books itself the way it does on the warehouse floor.
 */
import type { Consignment, DemoDb, Order, Pallet, Rpc } from './types'
import type { Ctx } from './rpc'
import { sendOut } from './rpc'

const ok = (extra: Record<string, unknown> = {}): Rpc => ({ ok: true, ...extra })
const fail = (code: string, extra: Record<string, unknown> = {}): Rpc => ({ ok: false, error_code: code, ...extra })
const now = () => new Date().toISOString()
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const posNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0

export const FREIGHT_COMPANIES = ['Freight broker 1', 'Freight broker 2', 'Freight broker 3', 'Post', 'Our driver', 'Other']

// ------------------------------------------------------------------- pallets

/** _freight_pallet_rows: cleaned rows, or null when any is not a pallet. Sizes may be missing until measured. */
export function palletRows(p: unknown): Pallet[] | null {
  if (!Array.isArray(p) || p.length > 20) return null
  const out: Pallet[] = []
  for (const r of p) {
    if (!isObj(r) || (r.type !== 'plain' && r.type !== 'chep')) return null
    const row: Pallet = { type: r.type }
    for (const f of ['length_cm', 'width_cm', 'height_cm', 'pallet_kg', 'weight_kg'] as const) {
      if (r[f] == null) continue
      if (!posNum(r[f])) return null
      row[f] = r[f] as number
    }
    out.push(row)
  }
  return out
}

/** freight_pallets_measured: at least one row, and every row has its type and three sizes. */
export const measured = (pallets: Pallet[]) =>
  pallets.length > 0 && pallets.every((p) => posNum(p.length_cm) && posNum(p.width_cm) && posNum(p.height_cm))

export function putPallets(db: DemoDb, orderId: string, rows: Pallet[]) {
  const f = db.freight.find((x) => x.order_id === orderId)
  if (f) { f.pallets = rows; return }
  db.freight.push({
    order_id: orderId, destination: null, pallets: rows, extras: [], instructions: null,
    booking: null, broker1_draft: null, broker2_job: null,
  })
}

// ------------------------------------------------------------------- booking

/** Booked, by any route. The `rebooked` trigger closes an open Rebook warning. */
function markBooked(db: DemoDb, o: Order, company: string | null, carrier: string | null, via: Order['booked_via'], at = now()) {
  o.status = 'booked'
  o.booked_at = at
  o.freight_company = company
  o.carrier = carrier
  o.booked_via = via
  for (const w of db.rebookWarnings) {
    if (w.order_id === o.id && w.cleared_at === null) { w.cleared_at = now(); w.cleared_how = 'rebooked' }
  }
}

/**
 * The auto_book trigger (0072): a No pallet order whose notes name one of the
 * team with a delivering verb ("Sam taking this") books itself to Our driver.
 */
export function autoBook(db: DemoDb, o: Order) {
  if (o.status !== 'wrapped' || !o.no_pallet || o.auto_book_off || !o.notes) return
  if (!/\b(take|taking|takes|drop|dropping|deliver|delivering)\b/i.test(o.notes)) return
  const named = db.users.some((u) => {
    const first = u.name.trim().split(/\s+/)[0]
    return u.active && first !== '' && new RegExp(`\\b${first.replace(/[^A-Za-z0-9]/g, '\\$&')}\\b`, 'i').test(o.notes!)
  })
  if (named) markBooked(db, o, 'Our driver', null, 'auto')
}

const holds = (k: string) => k === 'auto' || k === 'confirmed'

/** _freight_consignment_after_unlink */
function afterUnlink(db: DemoDb, carrierId: number) {
  const c = db.consignments.find((x) => x.carrier_id === carrierId)
  if (!c || c.state === 'dismissed' || c.state === 'ignored') return
  const held = db.links.some((l) => l.carrier_id === carrierId && (holds(l.kind) || l.kind === 'already_sent'))
  c.decision = !held ? null : c.state === 'matched' ? c.decision : { kind: 'none' }
  c.state = held ? 'matched' : 'new'
}

/** _order_unbook: back to Wrapped, or to in progress with a Rebook warning, and the sync's links let go. */
export function unbook(ctx: Ctx, orderId: string, to: 'wrapped' | 'in_progress'): Rpc {
  const { db } = ctx
  const o = db.orders.find((x) => x.id === orderId)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'booked') return fail('BAD_STATE')
  const mine = db.links.filter((l) => l.order_ref === o.id && holds(l.kind))
  if (to === 'in_progress') {
    const numbers = mine
      .map((l) => db.consignments.find((c) => c.carrier_id === l.carrier_id))
      .filter((c): c is Consignment => !!c && !c.cancelled)
      .map((c) => c.number).sort()
    db.rebookWarnings.push({
      order_id: o.id, freight_company: o.freight_company, carrier: o.carrier,
      consignment: numbers.length ? numbers.join(', ') : null, cleared_at: null, cleared_how: null,
    })
    o.status = 'in_progress'
    o.wrapped_at = null
    o.wrapped_by = null
  } else {
    o.status = 'wrapped'
  }
  o.booked_at = null
  o.freight_company = null
  o.carrier = null
  o.booked_via = null
  for (const l of mine) { l.kind = 'rejected'; afterUnlink(db, l.carrier_id) }
  return ok()
}

function bookOrder(ctx: Ctx, a: { p_order: string; p_freight_company?: string | null; p_carrier?: string | null }): Rpc {
  let carrier = (a.p_carrier ?? '').trim() || null
  const company = a.p_freight_company ?? null
  if (company !== null && !FREIGHT_COMPANIES.includes(company)) return fail('BAD_COMPANY')
  if (carrier && carrier.length > 100) return fail('BAD_CARRIER')
  if (company === 'Our driver') carrier = null
  const o = ctx.db.orders.find((x) => x.id === a.p_order)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'wrapped') return fail('BAD_STATE')
  markBooked(ctx.db, o, company, carrier, 'manual')
  return ok()
}

function undoAutoBook(ctx: Ctx, a: { p_order: string }): Rpc {
  const o = ctx.db.orders.find((x) => x.id === a.p_order)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'booked') return fail('BAD_STATE')
  if (o.booked_via !== 'auto') return fail('NOT_AUTO')
  const r = unbook(ctx, o.id, 'wrapped')
  if (r.ok) o.auto_book_off = true
  return r
}

function clearRebookWarning(ctx: Ctx, a: { p_order: string; p_how: string }): Rpc {
  if (a.p_how !== 'cancelled' && a.p_how !== 'ignored') return fail('BAD_HOW')
  const w = ctx.db.rebookWarnings.find((x) => x.order_id === a.p_order && x.cleared_at === null)
  if (!w) return fail('NOT_FOUND')
  w.cleared_at = now()
  w.cleared_how = a.p_how
  return ok()
}

function saveOrderPallets(ctx: Ctx, a: { p_order: string; p_pallets: unknown }): Rpc {
  const o = ctx.db.orders.find((x) => x.id === a.p_order)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'wrapped') return fail('BAD_STATE')
  const rows = palletRows(a.p_pallets)
  if (rows === null) return fail('BAD_PALLET')
  o.no_pallet = false
  if (rows.length > 0 || ctx.db.freight.some((f) => f.order_id === o.id)) putPallets(ctx.db, o.id, rows)
  return ok()
}

function setOrderNoPallet(ctx: Ctx, a: { p_order: string; p_no_pallet: boolean | null }): Rpc {
  const o = ctx.db.orders.find((x) => x.id === a.p_order)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'wrapped') return fail('BAD_STATE')
  if (a.p_no_pallet == null) return fail('BAD_REQUEST')
  const was = o.no_pallet
  o.no_pallet = a.p_no_pallet
  if (!was) autoBook(ctx.db, o)
  return ok()
}

const EXTRAS = ['tail_lift', 'residential', 'hand_unload', 'crane', 'authority_to_leave']

function saveOrderFreight(ctx: Ctx, a: {
  p_order: string; p_destination: unknown; p_pallets: unknown; p_extras: unknown; p_instructions?: string | null; p_booking?: unknown
}): Rpc {
  const { db } = ctx
  const o = db.orders.find((x) => x.id === a.p_order)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'wrapped') return fail('BAD_STATE')
  const d = a.p_destination
  const txt = (v: unknown, max: number) => typeof v === 'string' && v.trim() !== '' && v.length <= max
  if (!isObj(d) || (d.source !== 'address_book' && d.source !== 'suburb')
    || !txt(d.suburb, 100) || !txt(d.state, 10) || !txt(d.postcode, 10)) return fail('BAD_DESTINATION')
  for (const k of ['name', 'street']) {
    if (d[k] != null && (typeof d[k] !== 'string' || (d[k] as string).length > 200)) return fail('BAD_DESTINATION')
  }
  const dest: Record<string, unknown> = { source: d.source, suburb: d.suburb, state: d.state, postcode: d.postcode }
  if (d.source === 'address_book') {
    if (typeof d.broker1_location_id !== 'number' || !Number.isSafeInteger(d.broker1_location_id) || d.broker1_location_id <= 0) {
      return fail('BAD_DESTINATION')
    }
    dest.broker1_location_id = d.broker1_location_id
    if (d.name != null) dest.name = d.name
    if (d.street != null) dest.street = d.street
  }
  const p = a.p_pallets
  if (!Array.isArray(p) || p.length < 1 || p.length > 20) return fail('BAD_PALLET')
  for (const r of p) {
    if (!isObj(r) || (r.type !== 'plain' && r.type !== 'chep')) return fail('BAD_PALLET')
    if (!['length_cm', 'width_cm', 'height_cm', 'weight_kg'].every((f) => posNum(r[f]))) return fail('BAD_PALLET')
  }
  const extras: string[] = []
  for (const e of (Array.isArray(a.p_extras) ? a.p_extras : [])) {
    if (typeof e !== 'string' || !EXTRAS.includes(e)) return fail('BAD_EXTRA')
    if (!extras.includes(e)) extras.push(e)
  }
  if (a.p_instructions != null && a.p_instructions.length > 500) return fail('BAD_INSTRUCTIONS')
  let booking: Record<string, string> | null = null
  if (a.p_booking != null) {
    if (!isObj(a.p_booking)) return fail('BAD_BOOKING')
    booking = {}
    for (const k of ['pickup_at', 'item_description', 'reference', 'reference2']) {
      const v = a.p_booking[k]
      if (v == null) continue
      if (typeof v !== 'string' || v.length > 100) return fail('BAD_BOOKING')
      if (v.trim() !== '') booking[k] = v.trim()
    }
    if (booking.pickup_at && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(booking.pickup_at)) return fail('BAD_BOOKING')
  }
  let f = db.freight.find((x) => x.order_id === o.id)
  if (!f) {
    f = { order_id: o.id, destination: null, pallets: [], extras: [], instructions: null, booking: null, broker1_draft: null, broker2_job: null }
    db.freight.push(f)
  }
  f.destination = dest
  f.pallets = p as Pallet[]
  f.extras = extras
  if (a.p_instructions != null) f.instructions = a.p_instructions.trim() || null
  if (booking !== null) f.booking = booking
  const key = o.customer_name.trim().toLowerCase()
  if (key) db.destinations.set(key, dest)
  return ok()
}

function recordMade(ctx: Ctx, orderId: string, raw: unknown, idKey: 'draft_id' | 'job_id', opts: string[], field: 'broker1_draft' | 'broker2_job', bad: string): Rpc {
  const o = ctx.db.orders.find((x) => x.id === orderId)
  if (!o) return fail('NOT_FOUND')
  if (o.status !== 'wrapped' && o.status !== 'booked') return fail('BAD_STATE')
  if (!isObj(raw)) return fail(bad)
  const id = raw[idKey]
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return fail(bad)
  const rec: Record<string, unknown> = { [idKey]: id }
  for (const k of opts) {
    const v = raw[k]
    if (v == null) continue
    if (typeof v !== 'string' || v.length > 100) return fail(bad)
    if (v.trim() !== '') rec[k] = v.trim()
  }
  rec.created_at = now()
  rec.created_by = ctx.actorId
  const f = ctx.db.freight.find((x) => x.order_id === orderId)
  if (!f) return fail('NO_FREIGHT')
  f[field] = rec
  return ok()
}

// ----------------------------------------------------------------- shipments

/** _record_shipment: what Out for delivery follows once an order has gone. */
export function recordShipment(db: DemoDb, o: Order, consignment: string | null) {
  const f = db.freight.find((x) => x.order_id === o.id)
  const linked = db.links
    .filter((l) => l.order_ref === o.id && holds(l.kind))
    .map((l) => db.consignments.find((c) => c.carrier_id === l.carrier_id))
    .find((c) => c && !c.cancelled)
  const draft = f?.broker1_draft?.number as string | undefined
  const job = (f?.broker2_job?.consignment ?? f?.broker2_job?.job_id) as string | number | undefined
  const fromRecord = o.freight_company === 'Freight broker 1' ? draft
    : o.freight_company === 'Freight broker 2' ? job
      : o.freight_company === null ? (draft ?? job) : undefined
  const sentAt = o.sent_at ?? now()
  db.shipments = db.shipments.filter((s) => s.source_id !== o.id)
  db.shipments.push({
    source_id: o.id, customer_name: o.customer_name, invoice_number: o.invoice_number, no_pallet: o.no_pallet,
    freight_company: o.freight_company, carrier: o.carrier,
    consignment: consignment?.trim() || linked?.number || (fromRecord != null ? String(fromRecord) : null),
    destination: f?.destination ?? null, pallets: f?.pallets ?? [], sent_at: sentAt,
    delivered_at: o.no_pallet ? sentAt : null, delivered_how: o.no_pallet ? 'not_tracked' : null,
  })
}

function outForDelivery(ctx: Ctx) {
  const { db } = ctx
  const cutoff = Date.now() - 3 * 86_400_000
  return db.shipments
    .filter((s) => s.delivered_how !== 'not_tracked' && (s.delivered_at === null || Date.parse(s.delivered_at) > cutoff))
    .map((s) => {
      const t = db.links
        .filter((l) => l.order_ref === s.source_id && (holds(l.kind) || l.kind === 'already_sent'))
        .map((l) => db.consignments.find((c) => c.carrier_id === l.carrier_id))
        .filter((c): c is Consignment => !!c && !c.cancelled)
        .sort((a, b) => (a.left_at ?? '9').localeCompare(b.left_at ?? '9') || a.carrier_id - b.carrier_id)[0]
      return {
        source_id: s.source_id, customer_name: s.customer_name, invoice_number: s.invoice_number,
        freight_company: s.freight_company, carrier: s.carrier, consignment: t?.number ?? s.consignment,
        destination: s.destination, pallets: s.pallets, sent_at: s.sent_at,
        picked_up_at: t?.left_at ?? null, status_name: t?.status_name ?? null, status_at: t?.status_at ?? null,
        delivered_at: s.delivered_at, delivered_how: s.delivered_how,
      }
    })
    .sort((a, b) => Number(a.delivered_at !== null) - Number(b.delivered_at !== null)
      || a.sent_at.localeCompare(b.sent_at) || a.source_id.localeCompare(b.source_id))
}

function markShipmentDelivered(ctx: Ctx, a: { p_source_id: string }): Rpc {
  const s = ctx.db.shipments.find((x) => x.source_id === a.p_source_id)
  if (!s) return fail('NOT_FOUND')
  if (s.delivered_at !== null) return fail('ALREADY_DELIVERED')
  s.delivered_at = now()
  s.delivered_how = 'manual'
  return ok()
}

// ------------------------------------------------------- the sync's answers

function confirmConsignment(ctx: Ctx, a: { p_carrier: string; p_carrier_id: number; p_orders: string[] }): Rpc {
  const { db } = ctx
  const ids = [...new Set(a.p_orders ?? [])].sort()
  if (ids.length === 0) return fail('BAD_STATE')
  const c = db.consignments.find((x) => x.carrier === a.p_carrier && x.carrier_id === a.p_carrier_id)
  if (!c) return fail('NOT_FOUND')
  const orders = ids.map((id) => db.orders.find((o) => o.id === id))
  if (orders.some((o) => !o)) return fail('NOT_FOUND')
  if (c.cancelled) return fail('CANCELLED')
  const holdsOne = db.links.some((l) => l.carrier_id === c.carrier_id && ids.includes(l.order_ref) && holds(l.kind))
  if (!['new', 'suggested', 'unmatched'].includes(c.state) && !holdsOne) return fail('BAD_STATE')
  if (orders.some((o) => o!.status !== 'wrapped' && o!.status !== 'booked')) return fail('BAD_STATE')
  for (const o of orders as Order[]) {
    let applied: 'booked' | 'sent' | null = null
    if (o.status === 'wrapped') {
      markBooked(db, o, 'Freight broker 1', c.carrier_name, 'manual', c.created_at_carrier)
      applied = 'booked'
    } else if (o.freight_company === null) {
      o.freight_company = 'Freight broker 1'
      o.carrier = c.carrier_name
    }
    if (c.left_at) {
      o.status = 'completed'
      o.sent_at = c.left_at
      sendOut(db, o, c.number)
      applied = 'sent'
    }
    const l = db.links.find((x) => x.carrier_id === c.carrier_id && x.order_ref === o.id)
    if (l) { l.applied = l.kind === 'rejected' ? applied : (applied ?? l.applied); l.kind = 'confirmed'; l.evidence = null }
    else db.links.push({ carrier: 'broker1', carrier_id: c.carrier_id, order_ref: o.id, kind: 'confirmed', applied, evidence: null })
  }
  c.state = 'matched'
  c.decision = { kind: 'none' }
  return ok()
}

function rejectConsignment(ctx: Ctx, a: { p_carrier: string; p_carrier_id: number; p_order: string }): Rpc {
  const { db } = ctx
  const c = db.consignments.find((x) => x.carrier === a.p_carrier && x.carrier_id === a.p_carrier_id)
  if (!c) return fail('NOT_FOUND')
  if (!db.orders.some((o) => o.id === a.p_order)) return fail('NOT_FOUND')
  const l = db.links.find((x) => x.carrier_id === c.carrier_id && x.order_ref === a.p_order)
  if (l && holds(l.kind)) return fail('BAD_STATE')
  if (l) l.kind = 'rejected'
  else db.links.push({ carrier: 'broker1', carrier_id: c.carrier_id, order_ref: a.p_order, kind: 'rejected', applied: null, evidence: null })
  afterUnlink(db, c.carrier_id)
  return ok()
}

function dismissConsignment(ctx: Ctx, a: { p_carrier: string; p_carrier_id: number }): Rpc {
  const c = ctx.db.consignments.find((x) => x.carrier === a.p_carrier && x.carrier_id === a.p_carrier_id)
  if (!c) return fail('NOT_FOUND')
  if (c.state !== 'suggested' && c.state !== 'unmatched') return fail('BAD_STATE')
  c.state = 'dismissed'
  c.decision = { kind: 'none' }
  return ok()
}

/** The freight RPCs, or undefined when `name` is not one of them. */
export function freightRpc(ctx: Ctx, name: string, args: Record<string, unknown>): unknown {
  const a = args as never
  switch (name) {
    case 'book_order': return bookOrder(ctx, a)
    case 'unbook_order': return unbook(ctx, (args as { p_order: string }).p_order, 'wrapped')
    case 'undo_auto_book': return undoAutoBook(ctx, a)
    case 'clear_rebook_warning': return clearRebookWarning(ctx, a)
    case 'save_order_pallets': return saveOrderPallets(ctx, a)
    case 'set_order_no_pallet': return setOrderNoPallet(ctx, a)
    case 'save_order_freight': return saveOrderFreight(ctx, a)
    case 'record_broker1_draft':
      return recordMade(ctx, String(args.p_order), args.p_draft, 'draft_id', ['number', 'courier', 'service', 'pickup_at'], 'broker1_draft', 'BAD_DRAFT')
    case 'record_broker2_job':
      return recordMade(ctx, String(args.p_order), args.p_job, 'job_id', ['consignment', 'courier', 'service', 'pickup_at'], 'broker2_job', 'BAD_JOB')
    case 'out_for_delivery': return outForDelivery(ctx)
    case 'mark_shipment_delivered': return markShipmentDelivered(ctx, a)
    case 'confirm_consignment': return confirmConsignment(ctx, a)
    case 'reject_consignment': return rejectConsignment(ctx, a)
    case 'dismiss_consignment': return dismissConsignment(ctx, a)
    default: return undefined
  }
}

// ===================================================== the freight function

type Reply = { status: number; body: unknown }
const reply = (status: number, body: unknown): Reply => ({ status, body })

/** Who the demo's two brokers quote, and roughly what they charge. Invented, but shaped like a real rate card. */
const RATES = {
  broker1: [
    { courier: 'Carrier A', service: 'Road', account: 'Standard', base: 62, perKg: 0.11, perPallet: 18, carrier_id: 11, service_id: 101, slow: 1 },
    { courier: 'Carrier A', service: 'Express', account: 'Priority', base: 78, perKg: 0.14, perPallet: 22, carrier_id: 11, service_id: 102, slow: 0 },
    { courier: 'Carrier B', service: 'Road Express', account: 'Standard', base: 70, perKg: 0.12, perPallet: 20, carrier_id: 12, service_id: 103, slow: 1 },
    { courier: 'Carrier G', service: 'General', account: 'Standard', base: 55, perKg: 0.10, perPallet: 24, carrier_id: 17, service_id: 104, slow: 2 },
  ],
  broker2: [
    { courier: 'Carrier D', service: 'Pallet', base: 58, perKg: 0.12, perPallet: 19, carrier_id: 21, code: 'PLT', slow: 1 },
    { courier: 'Carrier E', service: 'General', base: 66, perKg: 0.10, perPallet: 21, carrier_id: 22, code: 'GEN', slow: 1 },
    { courier: 'Carrier F', service: 'General', base: 74, perKg: 0.09, perPallet: 17, carrier_id: 23, code: 'GEN', slow: 2 },
    { courier: 'Carrier B', service: 'Road Express', base: 72, perKg: 0.12, perPallet: 20, carrier_id: 12, code: 'RE', slow: 1 },
  ],
}
/** Further from the Melbourne warehouse costs more and takes longer. */
const ZONES: Record<string, { mult: number; days: number }> = {
  VIC: { mult: 1, days: 1 }, NSW: { mult: 1.35, days: 2 }, ACT: { mult: 1.4, days: 2 }, SA: { mult: 1.3, days: 2 },
  QLD: { mult: 1.6, days: 3 }, TAS: { mult: 1.7, days: 3 }, WA: { mult: 2.2, days: 5 }, NT: { mult: 2.4, days: 6 },
}
const EXTRA_COST: Record<string, number> = { tail_lift: 35, residential: 25, hand_unload: 40, crane: 120, authority_to_leave: 0 }

const r2 = (n: number) => Math.round(n * 100) / 100

/** 09:00 on the next Monday-to-Friday in Melbourne. */
function nextWorkday(d = new Date()): string {
  const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
  const t = new Date(`${ymd}T00:00:00Z`)
  do t.setUTCDate(t.getUTCDate() + 1)
  while (t.getUTCDay() === 0 || t.getUTCDay() === 6)
  return `${t.toISOString().slice(0, 10)}T09:00`
}
function addWorkdays(day: string, n: number): string {
  const t = new Date(`${day.slice(0, 10)}T00:00:00Z`)
  while (n > 0) {
    t.setUTCDate(t.getUTCDate() + 1)
    if (t.getUTCDay() !== 0 && t.getUTCDay() !== 6) n--
  }
  return t.toISOString().slice(0, 10)
}

type QuoteBody = { order_id?: string; destination?: Record<string, unknown>; pallets?: Pallet[]; extras?: string[]; pickup_at?: string }

function checkQuotable(db: DemoDb, b: QuoteBody): Reply | null {
  const o = db.orders.find((x) => x.id === b.order_id)
  if (o && o.no_pallet) return reply(422, { error: 'NO_PALLET', message: 'A No pallet order is not quoted.' })
  const d = b.destination
  if (!isObj(d) || typeof d.state !== 'string' || typeof d.postcode !== 'string' || !/^\d{4}$/.test(d.postcode)) {
    return reply(422, { error: 'BAD_DESTINATION', message: 'Invalid postcode' })
  }
  if (!Array.isArray(b.pallets) || b.pallets.length === 0 || !b.pallets.every((p) => posNum(p.weight_kg) && posNum(p.length_cm))) {
    return reply(422, { error: 'BAD_PALLET', message: "Fill in every pallet's size and weight." })
  }
  return null
}

function quotes(b: QuoteBody, broker: 'broker1' | 'broker2') {
  const zone = ZONES[String(b.destination!.state).toUpperCase()] ?? ZONES.NSW
  const kg = b.pallets!.reduce((s, p) => s + (p.weight_kg ?? 0), 0)
  const n = b.pallets!.length
  const extras = b.extras ?? []
  const unpriced = broker === 'broker2' ? extras.filter((e) => e === 'hand_unload' || e === 'crane') : []
  const extraCost = extras.filter((e) => !(unpriced as string[]).includes(e)).reduce((s, e) => s + (EXTRA_COST[e] ?? 0), 0)
  // A pinch of variety by postcode, so two addresses in one state don't price identically.
  const wobble = 1 + (Number(String(b.destination!.postcode).slice(-2)) % 7) / 100
  const pickup = b.pickup_at ?? nextWorkday()
  const list = RATES[broker].map((r) => {
    const before = r2((r.base + r.perKg * kg + r.perPallet * n) * zone.mult * wobble + extraCost)
    const gst = r2(before * 0.1)
    const days = zone.days + r.slow
    const q: Record<string, unknown> = {
      courier: r.courier, service: r.service, account: 'account' in r ? r.account : 'Business delivery',
      days, before_gst: before, gst, total: r2(before + gst), eta: addWorkdays(pickup, days),
    }
    if (broker === 'broker1') q.draft = { carrier_id: r.carrier_id, service_id: (r as { service_id: number }).service_id, account_id: 900 + r.carrier_id, company_account_id: 1 }
    else q.book = { carrier_id: r.carrier_id, service_code: (r as { code: string }).code, job_type: extras.includes('residential') ? 3 : 2 }
    return q
  })
  return { quotes: list, ...(unpriced.length ? { unpriced_extras: unpriced } : {}) }
}

/** Suburbs the demo knows, for the "not in the address book" search. Public place names, nothing more. */
const SUBURBS = [
  ['DANDENONG SOUTH', 'VIC', '3175'], ['BRAESIDE', 'VIC', '3195'], ['LAVERTON NORTH', 'VIC', '3026'], ['THOMASTOWN', 'VIC', '3074'],
  ['GEELONG', 'VIC', '3220'], ['BALLARAT', 'VIC', '3350'], ['BENDIGO', 'VIC', '3550'], ['BOX HILL', 'VIC', '3128'], ['BOX HILL NORTH', 'VIC', '3129'],
  ['WETHERILL PARK', 'NSW', '2164'], ['SMITHFIELD', 'NSW', '2164'], ['ALEXANDRIA', 'NSW', '2015'], ['NEWCASTLE', 'NSW', '2300'],
  ['WOLLONGONG', 'NSW', '2500'], ['FYSHWICK', 'ACT', '2609'], ['ACACIA RIDGE', 'QLD', '4110'], ['EAGLE FARM', 'QLD', '4009'],
  ['TOWNSVILLE', 'QLD', '4810'], ['WINGFIELD', 'SA', '5013'], ['ELIZABETH PARK', 'SA', '5113'], ['MOONAH', 'TAS', '7009'],
  ['WELSHPOOL', 'WA', '6106'], ['WINNELLIE', 'NT', '0820'],
].map(([suburb, state, postcode]) => ({ suburb, state, postcode }))

let made = 0

/** POST /functions/v1/freight */
function freightFunction(db: DemoDb, b: Record<string, unknown>): Reply {
  switch (b.action) {
    case 'address_book':
      return reply(200, { addresses: [...db.addressBook] })
    case 'suburbs': {
      const q = String(b.q ?? '').trim().toUpperCase()
      if (q.length < 3) return reply(200, { suburbs: [] })
      return reply(200, { suburbs: SUBURBS.filter((s) => s.suburb.includes(q) || s.postcode.startsWith(q)).slice(0, 10) })
    }
    case 'quote':
    case 'broker2_quote': {
      const bad = checkQuotable(db, b as QuoteBody)
      return bad ?? reply(200, quotes(b as QuoteBody, b.action === 'quote' ? 'broker1' : 'broker2'))
    }
    case 'broker1_create_draft': {
      const bad = checkQuotable(db, b as QuoteBody)
      if (bad) return bad
      const id = 20_040_000 + (++made) * 17
      return reply(200, { draft_id: id, number: `PC${id}` })
    }
    case 'broker2_create_job': {
      const bad = checkQuotable(db, b as QuoteBody)
      if (bad) return bad
      const d = (b as QuoteBody).destination!
      if (d.source !== 'address_book' || !d.street) {
        return reply(422, { error: 'NEEDS_STREET', message: 'A Freight broker 2 job needs a street address.' })
      }
      return reply(200, { job_id: 6_100_000 + (++made) * 31, consignment: null })
    }
    default:
      return reply(400, { error: 'BAD_ACTION' })
  }
}

// ================================================= the freight-sync function

const COUNTS = { seen: 0, details: 0, moved: 0, marked: 0, unmatched: 0, already_sent: 0, ignored: 0, refused: 0 }

/**
 * POST /functions/v1/freight-sync — "Check now". The real sync reads every
 * consignment that changed at Freight broker 1. Here the only consignments
 * that can appear are drafts this visitor made: each one is "converted" into a
 * booked consignment and, because the draft id is an exact key, books its
 * Wrapped order automatically, as the sync does with automatic moves on.
 */
function syncFunction(db: DemoDb): Reply {
  const counts = { ...COUNTS }
  const started = now()
  for (const f of db.freight) {
    const draft = f.broker1_draft
    const o = db.orders.find((x) => x.id === f.order_id)
    if (!draft || !o || typeof draft.draft_id !== 'number') continue
    if (db.consignments.some((c) => c.pending_ids.includes(draft.draft_id as number))) continue
    const id = 70_020_000 + db.consignments.length * 13
    const dest = f.destination ?? {}
    const kg = f.pallets.reduce((s, p) => s + (p.weight_kg ?? 0), 0)
    const c: Consignment = {
      carrier: 'broker1', carrier_id: id, number: `MS${id}`, carrier_consignment_id: null,
      ref1: o.customer_name.toUpperCase(), ref2: o.purchase_order ?? '', ref3: o.invoice_number ?? '',
      to_name: String(dest.name ?? o.customer_name).toUpperCase(), to_suburb: String(dest.suburb ?? ''),
      to_postcode: String(dest.postcode ?? ''), to_state: String(dest.state ?? ''),
      created_at_carrier: started, status_id: 1, status_name: 'Booked', status_at: started,
      left_at: null, delayed: false, cancelled: false, delivered: false,
      pallet_count: f.pallets.length || null, weight_kg: kg || null, pending_ids: [draft.draft_id], is_test: false,
      carrier_name: (draft.courier as string | undefined) ?? 'Carrier A', state: 'matched', decision: { kind: 'none' },
    }
    db.consignments.push(c)
    counts.seen++
    const evidence = {
      keys: ['draft'], weight: 'agrees', expected_kg: kg || null, actual_kg: kg || null,
      pallets: 'agrees', order_pallets: f.pallets.length, consignment_pallets: f.pallets.length,
      destination: 'agrees', destination_from: 'ship_to', name: 'agrees',
    }
    if (o.status === 'wrapped') {
      markBooked(db, o, 'Freight broker 1', c.carrier_name, 'sync', started)
      db.links.push({ carrier: 'broker1', carrier_id: id, order_ref: o.id, kind: 'auto', applied: 'booked', evidence })
      counts.moved++
    } else {
      db.links.push({ carrier: 'broker1', carrier_id: id, order_ref: o.id, kind: 'auto', applied: null, evidence })
    }
  }
  counts.seen += db.consignments.filter((c) => Date.parse(c.created_at_carrier) > Date.now() - 10 * 86_400_000).length - counts.seen
  db.syncRuns.push({ started_at: started, ok: true })
  return reply(200, { status: 'done', counts })
}

/** What `fetch` to an Edge Function gets back in the demo. */
export function demoFunction(db: DemoDb, name: string, body: Record<string, unknown>): Reply {
  if (name === 'freight') return freightFunction(db, body)
  if (name === 'freight-sync') return syncFunction(db)
  return reply(404, { error: 'NOT_FOUND' })
}
