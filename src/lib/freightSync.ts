// The Freight broker 1 booking sync, as the order screens see it.
//
// A scheduled Edge Function (supabase/functions/freight-sync) reads the
// consignments that changed in Freight broker 1, stores them with what it decided,
// links them to orders and records each run (migration 0066). Staff answer its
// marks through confirm_consignment, reject_consignment and dismiss_consignment
// (0068). This module reads all of that in one query, works out which marks sit
// on which order card, words them exactly as the screens show them, and runs
// the sync on demand ("Check now").

import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { useTableInvalidation } from './realtime'
import { rpc, type RpcResult } from './rpc'
import type { Order } from './orders'
import { inBusinessHours } from './freightShared/schedule'
import { evidenceFor } from './freightShared/signals'
import type { RunCounts } from './freightShared/syncTypes'
import type {
  Candidate, Check, Consignment, Decision, Evidence, Link, MarkReason, MoveAction, OrderFacts, StoredConsignment,
} from './freightShared/syncTypes'

export type {
  Candidate, Carrier, Check, Consignment, Decision, Evidence, Link, LinkKind, MarkReason, MoveAction, StoredConsignment,
} from './freightShared/syncTypes'
export type { RunCounts } from './freightShared/syncTypes'

export type SyncLink = Link & { evidence: Evidence | null }
export type SyncData = {
  consignments: StoredConsignment[]
  links: SyncLink[]
  lastRun: { started_at: string; ok: boolean | null } | null
  lastGoodRun: string | null
}
/**
 * One mark on one order card. `others` are the other orders it may belong to
 * ("Or one of these"); `pairWith` is the other order of a pair, confirmed
 * together. `linked` (R15): this order already holds the consignment (an auto
 * or confirmed link), so the mark never offers "Not it"; un-booking undoes it.
 */
export type OrderMark = {
  consignment: StoredConsignment; reason: MarkReason; action?: MoveAction; evidence: Evidence | null
  others: Candidate[]; pairWith?: string; linked: boolean
}
type ConsignmentKey = Pick<Consignment, 'carrier' | 'carrier_id'>

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
/**
 * The order screens load consignments booked this far back, as long as the sync
 * re-decides unsettled ones, plus any carrying a mark however old: the sync
 * follows linked consignments past 14 days, and marks one that turns cancelled
 * or delayed.
 */
const WINDOW_DAYS = 14
const UNMATCHED_DAYS = 7
const HEALTH_MINUTES = 30

/** Words the screens show beside the marks and the health line. */
export const SYNC_COPY = {
  confirm: "It's this order",
  reject: 'Not it',
  others: 'Or one of these',
  unmatched: 'In Freight broker 1, not matched',
  checkNow: 'Check now',
} as const

// ---- reading -------------------------------------------------------------------------------

type RawConsignment = Omit<StoredConsignment, 'created_at' | 'weight_kg'> & {
  created_at_carrier: string; weight_kg: number | string | null; freight_consignment_links?: SyncLink[] | null
}

const COLUMNS = 'carrier, carrier_id, number, carrier_consignment_id, ref1, ref2, ref3, to_name, to_suburb, to_postcode, to_state, '
  + 'created_at_carrier, status_id, status_name, status_at, left_at, delayed, cancelled, delivered, pallet_count, weight_kg, pending_ids, is_test, carrier_name, '
  + 'state, decision, freight_consignment_links(carrier, carrier_id, order_ref, kind, applied, evidence)'

// created_at_carrier is the column; the shared types call it created_at. The embedded links go to SyncData.links.
function toStored({ created_at_carrier, weight_kg, ...rest }: RawConsignment): StoredConsignment {
  delete rest.freight_consignment_links
  return { ...rest, created_at: created_at_carrier, weight_kg: weight_kg == null ? null : Number(weight_kg) }
}

async function readSync(): Promise<SyncData> {
  const since = new Date(Date.now() - WINDOW_DAYS * DAY_MS).toISOString()
  const [consignments, last, good] = await Promise.all([
    supabase.from('freight_consignments').select(COLUMNS)
      .or(`created_at_carrier.gte."${since}",decision->>kind.eq.mark`)
      .order('created_at_carrier', { ascending: false }),
    supabase.from('freight_sync_runs').select('started_at, ok').order('started_at', { ascending: false }).limit(1),
    supabase.from('freight_sync_runs').select('started_at').eq('ok', true).order('started_at', { ascending: false }).limit(1),
  ])
  for (const r of [consignments, last, good]) if (r.error) throw r.error
  const rows = (consignments.data ?? []) as unknown as RawConsignment[]
  const lastRun = ((last.data ?? []) as { started_at: string; ok: boolean | null }[])[0] ?? null
  const lastGood = ((good.data ?? []) as { started_at: string }[])[0] ?? null
  return {
    consignments: rows.map(toStored),
    links: rows.flatMap((r) => r.freight_consignment_links ?? []),
    lastRun,
    lastGoodRun: lastGood?.started_at ?? null,
  }
}

/** The sync's consignments booked in the last 14 days or carrying a mark, their links, and its runs; live on all three tables. */
export function useFreightSync() {
  useTableInvalidation('freight-sync-changes', ['freight_consignments', 'freight_consignment_links', 'freight_sync_runs'], 'freight-sync')
  return useQuery({ queryKey: ['freight-sync'], queryFn: readSync })
}

// ---- marks ---------------------------------------------------------------------------------

const sameConsignment = (l: Link, c: ConsignmentKey) => l.carrier === c.carrier && l.carrier_id === c.carrier_id
const holds = (l: Link) => l.kind === 'auto' || l.kind === 'confirmed'

const both = (a: Check, b: Check): Check =>
  a === 'conflicts' || b === 'conflicts' ? 'conflicts' : a === 'agrees' && b === 'agrees' ? 'agrees' : 'unknown'

/**
 * The two orders of a pair as one shipment. A pair has no key of its own, and
 * the sync only pairs orders whose summed weight fits (R8), so the weight
 * agrees; the combined expected weight is not recorded, so it stays null.
 * Pallets are the two orders' counts summed against the consignment's.
 */
function pairEvidence(c: StoredConsignment, a: Evidence, b: Evidence): Evidence {
  const order_pallets = a.order_pallets != null && b.order_pallets != null ? a.order_pallets + b.order_pallets : null
  const pallets: Check = order_pallets == null || c.pallet_count == null ? 'unknown' : order_pallets === c.pallet_count ? 'agrees' : 'conflicts'
  return {
    keys: [], weight: 'agrees', expected_kg: null, actual_kg: c.weight_kg,
    pallets, order_pallets, consignment_pallets: c.pallet_count,
    destination: both(a.destination, b.destination), name: both(a.name, b.name),
  }
}

/**
 * The marks on one order's card. A mark linked to this order shows on it; a
 * confirmed pair's mark shows on both orders, each naming the other, so "It's
 * this order" confirms both together. A pair suggestion shows on both orders,
 * unless either was rejected for it. Otherwise a mark shows on its first
 * candidate not rejected for that consignment, with the rest beside it.
 */
export function marksFor(orderId: string, data: SyncData): OrderMark[] {
  const marks: OrderMark[] = []
  for (const c of data.consignments) {
    const d: Decision | null = c.decision
    if (d?.kind !== 'mark') continue
    const links = data.links.filter((l) => sameConsignment(l, c))
    const rejected = new Set(links.filter((l) => l.kind === 'rejected').map((l) => l.order_ref))
    const linked = links.some((l) => l.order_ref === orderId && holds(l))
    const base = { consignment: c, reason: d.reason, action: d.action, linked }

    if (linked) {
      const own = d.candidates.find((k) => k.order_ref === orderId)
      if (!own) continue
      // A confirmed pair: the other order holds it too and carries the same mark (so it is still open).
      const partners = d.candidates.filter((k) => k.order_ref !== orderId && links.some((l) => l.order_ref === k.order_ref && holds(l)))
      marks.push({ ...base, evidence: own.evidence, others: [], ...(partners.length === 1 ? { pairWith: partners[0].order_ref } : {}) })
      continue
    }
    if (d.pair) {
      const [a, b] = d.pair
      if ((orderId !== a && orderId !== b) || rejected.has(a) || rejected.has(b)) continue
      const ea = d.candidates.find((k) => k.order_ref === a)?.evidence
      const eb = d.candidates.find((k) => k.order_ref === b)?.evidence
      marks.push({ ...base, evidence: ea && eb ? pairEvidence(c, ea, eb) : null, others: [], pairWith: orderId === a ? b : a })
      continue
    }
    const open = d.candidates.filter((k) => !rejected.has(k.order_ref))
    if (open[0]?.order_ref !== orderId) continue
    marks.push({ ...base, evidence: open[0].evidence, others: open.slice(1) })
  }
  return marks
}

/** What "It's this order" and "Not it" are offered for (R15). */
export function offers(mark: OrderMark): { confirm: boolean; reject: boolean } {
  return {
    confirm: mark.reason === 'suggest' || mark.reason === 'shared_key' || mark.reason === 'would_move',
    reject: !mark.linked && mark.reason !== 'delayed' && mark.reason !== 'cancelled',
  }
}

const WOULD: Record<MoveAction, string> = {
  book: 'Would book automatically',
  send: 'Would send out automatically',
  book_and_send: 'Would book and send out automatically',
}

/** The mark's first line. A suggestion leads with what was found; the others say what is wrong. */
export function markHeadline(mark: OrderMark): string {
  switch (mark.reason) {
    case 'would_move': return mark.action ? WOULD[mark.action] : foundText(mark.consignment)
    case 'not_wrapped': return 'Booked in Freight broker 1 but not wrapped yet'
    case 'delayed': return 'Delayed in Freight broker 1, not picked up yet'
    case 'cancelled': return 'Freight broker 1 consignment cancelled'
    default: return foundText(mark.consignment)
  }
}

/** "Booked automatically from Freight broker 1 MS… · PO ✓ · …" on an order the sync booked; null otherwise. */
export function autoLineFor(orderId: string, data: SyncData): string | null {
  for (const l of data.links) {
    if (l.order_ref !== orderId || l.kind !== 'auto' || l.applied !== 'booked') continue
    const c = data.consignments.find((x) => sameConsignment(l, x))
    if (!c) continue
    const why = evidenceText(l.evidence, false)
    return `Booked automatically from Freight broker 1 ${c.number}${why ? ` · ${why}` : ''}`
  }
  return null
}

// ---- wording -------------------------------------------------------------------------------

const KEY_TEXT: [Evidence['keys'][number], string][] = [['draft', 'draft ✓'], ['po', 'PO ✓'], ['invoice', 'invoice ✓']]
const NO_KEY_WEIGHT: Record<Check, string> = { agrees: 'weight fits', conflicts: "weight doesn't fit", unknown: 'weight unknown' }

/**
 * The checks, short: "PO ✓ · weight ✓ · pallets ✓ · destination ✓", or "No PO,
 * weight fits" when no exact key matched. A check that disagrees says so; one
 * nobody could make is left out. The destination speaks only from the order's own
 * Ship To or notes: a depot the customer's goods went to before agrees for every
 * one of that customer's orders, and a head-office Ship To (every Redgum order)
 * conflicts for all of them, so neither says which order this is. A conflict
 * shows only when the notes name another state.
 * Empty for a link a person made, which carries no evidence.
 * Capitalised only when it starts a line: after "… MS900003 · " it reads "draft ✓".
 */
export function evidenceText(e: Evidence | null, startsLine = true): string {
  if (!e) return ''
  const parts: string[] = []
  if (e.keys.length === 0) {
    parts.push(`no PO, ${NO_KEY_WEIGHT[e.weight]}`)
  } else {
    for (const [key, text] of KEY_TEXT) if (e.keys.includes(key)) parts.push(text)
    if (e.weight === 'agrees') parts.push('weight ✓')
    if (e.weight === 'conflicts') parts.push("weight doesn't fit")
  }
  if (e.pallets === 'agrees') parts.push('pallets ✓')
  if (e.pallets === 'conflicts') parts.push("pallets don't match")
  if (e.destination === 'agrees' && e.destination_from !== 'depot') parts.push('destination ✓')
  if (e.destination === 'conflicts' && e.destination_from === 'notes') parts.push("destination doesn't match")
  const text = parts.join(' · ')
  return startsLine ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

const MELBOURNE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Australia/Melbourne', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
})
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "24 Nov", "11:29am" and the Melbourne date, for one moment. */
function melbourne(at: Date): { day: string; clock: string; date: string } {
  const p: Record<string, string> = {}
  for (const part of MELBOURNE.formatToParts(at)) p[part.type] = part.value
  const hour = Number(p.hour) % 24
  return {
    day: `${Number(p.day)} ${MONTHS[Number(p.month) - 1]}`,
    clock: `${hour % 12 || 12}:${p.minute}${hour < 12 ? 'am' : 'pm'}`,
    date: `${p.year}-${p.month}-${p.day}`,
  }
}

/** "ELIZABETH PARK" -> "Elizabeth Park", "O'HALLORAN HILL" -> "O'Halloran Hill". */
function titleCase(s: string): string {
  return s.trim().toLowerCase().split(/([\s-]+)/).map((w) => {
    const up = w.charAt(0).toUpperCase() + w.slice(1)
    return /^[a-z]'[a-z]/i.test(up) ? up.slice(0, 2) + up.charAt(2).toUpperCase() + up.slice(3) : up
  }).join('')
}

/** "Elizabeth Park SA", "1 pallet 190 kg" and "24 Nov 11:29am" (booked, Melbourne time): each '' when unknown. */
export function consignmentParts(c: Consignment): { place: string; load: string; booked: string } {
  const place = [titleCase(c.to_suburb), c.to_state.trim()].filter(Boolean).join(' ')
  const load = [
    c.pallet_count == null ? '' : `${c.pallet_count} ${c.pallet_count === 1 ? 'pallet' : 'pallets'}`,
    c.weight_kg == null ? '' : `${Math.round(c.weight_kg).toLocaleString('en-AU')} kg`,
  ].filter(Boolean).join(' ')
  const created = new Date(c.created_at)
  const when = Number.isNaN(created.getTime()) ? null : melbourne(created)
  return { place, load, booked: when ? `${when.day} ${when.clock}` : '' }
}

/** "Found in Freight broker 1: MS70011354, Elizabeth Park SA, 1 pallet 190 kg, booked 24 Nov 11:29am". Unknown parts are left out. */
export function foundText(c: Consignment): string {
  const { place, load, booked } = consignmentParts(c)
  return `Found in Freight broker 1: ${[c.number, place, load, booked ? `booked ${booked}` : ''].filter(Boolean).join(', ')}`
}

/** "24 Nov 2:15pm": when Freight broker 1 shows the goods left, in Melbourne time; null while they have not. */
export function pickedUpAt(c: Pick<Consignment, 'left_at'>): string | null {
  const at = c.left_at ? new Date(c.left_at) : null
  if (!at || Number.isNaN(at.getTime())) return null
  const m = melbourne(at)
  return `${m.day} ${m.clock}`
}

// ---- lists and health ----------------------------------------------------------------------

/** "In Freight broker 1, not matched": unmatched consignments booked in the last 7 days, newest first. */
export function unmatchedRecent(data: SyncData, now: Date): StoredConsignment[] {
  const from = now.getTime() - UNMATCHED_DAYS * DAY_MS
  return data.consignments
    .filter((c) => c.state === 'unmatched' && Date.parse(c.created_at) >= from)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

/**
 * "Freight broker 1 last checked 2:35pm", from the latest run's start (with the day
 * when it was not today). It warns when no run has succeeded in the last 30
 * minutes and all of those minutes were business hours, so not at night, at
 * weekends, or in the first half hour of the morning. The warning names the
 * last good check instead, since the latest run may be the one that failed.
 */
export function health(data: SyncData, now: Date): { text: string; warning: boolean } {
  const today = melbourne(now).date
  const when = (iso: string) => {
    const at = melbourne(new Date(iso))
    return `${at.date === today ? '' : `${at.day} `}${at.clock}`
  }
  const windowStart = now.getTime() - HEALTH_MINUTES * MINUTE_MS
  const stale = data.lastGoodRun == null || Date.parse(data.lastGoodRun) < windowStart
  const warning = stale && inBusinessHours(now) && inBusinessHours(new Date(windowStart))
  if (!data.lastRun) return { text: 'Freight broker 1 not checked yet', warning }
  if (!warning) return { text: `Freight broker 1 last checked ${when(data.lastRun.started_at)}`, warning }
  return {
    text: data.lastGoodRun ? `Freight broker 1 not checked successfully since ${when(data.lastGoodRun)}` : 'Freight broker 1 not checked successfully yet',
    warning,
  }
}

const cmp = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0)
const agrees = (c: Check) => Number(c === 'agrees')

/** An open order as the sync's snapshot (0067) describes it. The order screens load no wrapped time, nor the learned depots. */
function factsOf(o: Order): OrderFacts {
  return {
    ref: o.id, archived: false, status: o.status === 'completed' ? 'sent' : o.status,
    customer_name: o.customer_name, invoice_number: o.invoice_number,
    purchase_order: o.purchase_order, notes: o.notes, ship_postcode: o.ship_to?.postcode || null,
    created_at: o.created_at, wrapped_at: null, sent_at: null,
    // Allocated goods without empties, as the snapshot sums them; quoted pallets are the saved quote's rows.
    goods_kg: o.weight_kg, quoted_pallets: o.freight?.pallets?.length ?? null, draft_id: o.freight?.broker1_draft?.draft_id ?? null,
  }
}

/**
 * The open orders to offer when attaching a not-matched consignment, most
 * likely first. Spec section 3's ranking on the sync's own checks (exact key,
 * closest weight, pallets agreeing, destination agreeing, then the order
 * wrapped first), with one step added after the key: orders whose customer
 * name or destination agrees come before the rest, since a not-matched
 * consignment has no candidate whose weight fits as well. Two stand-ins: the
 * order created first replaces wrapped first, and destinations learned from
 * earlier matches are not known here, so only the Ship To postcode and the
 * notes' state count.
 */
export function attachChoices(c: Consignment, orders: Order[]): Order[] {
  const gap = (e: Evidence) => (e.actual_kg == null || e.expected_kg == null ? Infinity : Math.abs(e.actual_kg - e.expected_kg))
  return orders
    .map((o) => ({ o, e: evidenceFor(factsOf(o), c, []) }))
    .sort((a, b) => cmp(Number(b.e.keys.length > 0), Number(a.e.keys.length > 0))
      || cmp(Math.max(agrees(b.e.name), agrees(b.e.destination)), Math.max(agrees(a.e.name), agrees(a.e.destination)))
      || cmp(gap(a.e), gap(b.e))
      || cmp(agrees(b.e.pallets), agrees(a.e.pallets))
      || cmp(agrees(b.e.destination), agrees(a.e.destination))
      || cmp(a.o.created_at, b.o.created_at)
      || cmp(a.o.id, b.o.id))
    .map((s) => s.o)
}

// ---- actions -------------------------------------------------------------------------------

function refresh() {
  queryClient.invalidateQueries({ queryKey: ['freight-sync'] })
  queryClient.invalidateQueries({ queryKey: ['orders'] })
}
const at = (c: ConsignmentKey) => ({ p_carrier: c.carrier, p_carrier_id: c.carrier_id })

/** "It's this order" (both orders of a pair together), or attaching a not-matched consignment to an order. */
export function useConfirmConsignment() {
  return useMutation<RpcResult, Error, { consignment: ConsignmentKey; orderIds: string[] }>({
    mutationFn: (v) => rpc('confirm_consignment', { ...at(v.consignment), p_orders: v.orderIds }),
    onSuccess: refresh,
  })
}

/** "Not it": that order is never offered for this consignment again. */
export function useRejectConsignment() {
  return useMutation<RpcResult, Error, { consignment: ConsignmentKey; orderId: string }>({
    mutationFn: (v) => rpc('reject_consignment', { ...at(v.consignment), p_order: v.orderId }),
    onSuccess: refresh,
  })
}

/** Hides a consignment nobody needs to match. */
export function useDismissConsignment() {
  return useMutation<RpcResult, Error, { consignment: ConsignmentKey }>({
    mutationFn: (v) => rpc('dismiss_consignment', at(v.consignment)),
    onSuccess: refresh,
  })
}

const SESSION_ENDED = 'Your session has ended. Sign in again.'
export const CHECK_FAILED = "Couldn't check Freight broker 1. Try again."

/** What "Check now" hands back: a finished run, with its counts when they could be read, or one already going. */
export type CheckResult = { status: 'done'; counts?: RunCounts } | { status: 'busy' }
const COUNT_KEYS = ['seen', 'details', 'moved', 'marked', 'unmatched', 'already_sent', 'ignored', 'refused'] as const
const isCounts = (v: unknown): v is RunCounts =>
  typeof v === 'object' && v != null && COUNT_KEYS.every((k) => typeof (v as Record<string, unknown>)[k] === 'number')

/**
 * Runs the sync now under the person's session. `busy` means a run was already
 * going (a scheduled one, or someone else's tap); its results arrive the same
 * way. Every failure is an Error whose message is ready to show.
 */
async function checkNow(): Promise<CheckResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error(SESSION_ENDED)
  let res: Response
  try {
    res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/freight-sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
  } catch {
    throw new Error("Couldn't reach Freight broker 1. Try again.")
  }
  if (res.status === 401) throw new Error(SESSION_ENDED)
  if (res.status === 503) throw new Error("Freight broker 1 checking isn't set up yet.")
  const body = await res.json().catch(() => null) as { status?: unknown; counts?: unknown } | null
  if (res.ok && body?.status === 'busy') return { status: 'busy' }
  if (res.ok && body?.status === 'done') return isCounts(body.counts) ? { status: 'done', counts: body.counts } : { status: 'done' }
  throw new Error(CHECK_FAILED)
}

export function useCheckNow() {
  return useMutation<CheckResult, Error, void>({
    mutationFn: checkNow,
    // A failed run is recorded too, so the health line changes either way.
    onSettled: refresh,
  })
}
