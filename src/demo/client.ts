/**
 * A stand-in for the Supabase client, backed by an in-memory database.
 *
 * The demo has no server. Everything lives in this module, which means every
 * visitor gets their own copy of the world and a refresh puts it back exactly
 * as it was — nothing anyone does here can affect anyone else.
 *
 * It implements only what the app actually calls: a dozen tables, the RPCs in
 * rpc.ts, freight.ts and stockCheck.ts, a little auth, and realtime as a no-op. It is not a general PostgREST
 * emulator, and it does not need to be. The column list in `.select()` is
 * ignored — each table is materialised with its embeds already attached, and
 * returning a few extra fields costs nothing because every caller maps the
 * shape it wants explicitly.
 */
import { buildWorld, DEMO_PIN } from './seed'
import { callRpc, type Ctx } from './rpc'
import type { RealtimeChannel } from '@supabase/supabase-js'
import type { DemoDb } from './types'
import { measured } from './freight'

const SIZES: Record<string, { pack_size: number; box_weight_kg: number; sort_order: number }> = {
  '500ml': { pack_size: 9, box_weight_kg: 5, sort_order: 1 },
  '750ml': { pack_size: 9, box_weight_kg: 7, sort_order: 2 },
  '1L': { pack_size: 9, box_weight_kg: 9, sort_order: 3 },
  '5L': { pack_size: 3, box_weight_kg: 15, sort_order: 4 },
  '10L': { pack_size: 1, box_weight_kg: 10, sort_order: 5 },
  '20L': { pack_size: 1, box_weight_kg: 20, sort_order: 6 },
}

let db: DemoDb = buildWorld()
let actorId: string | null = null

export const demoDb = () => db
export const demoPin = DEMO_PIN
/** Rebuilds the world and signs the visitor out, which is what a page load
 *  does. The banner's Reset just reloads; this exists for tests. */
export function resetWorld(): void {
  db = buildWorld()
  actorId = null
  session = null
  emit('SIGNED_OUT')
}

const hoursBetween = (a: string | null, b: string | null): number | null => {
  if (!a || !b) return null
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const n = (m(b) - m(a)) / 60
  return n > 0 ? Math.round(n * 10000) / 10000 : null
}

const userName = (id: string) => db.users.find((u) => u.id === id)?.name ?? ''

// --------------------------------------------------------------- table views
// Each returns rows already shaped the way the app's queries expect, embeds
// included.
function rowsFor(table: string): Record<string, unknown>[] {
  switch (table) {
    case 'users':
      return db.users.map((u) => ({
        id: u.id, auth_user_id: u.id, name: u.name, role: u.role, active: u.active,
        show_in_timesheets: u.show_in_timesheets, wrapped_alerts: u.wrapped_alerts, created_at: u.created_at,
      }))

    case 'products':
      return db.products.map((p) => ({
        id: p.id, name: p.name, colour_hex: p.colour_hex, company: p.company, active: p.active,
        created_at: p.created_at,
        product_sizes: p.sizes.map((s) => ({ size_code: s })),
      }))

    case 'stock_levels':
      // The view: every active KC product × size, with a missing row as zero.
      return db.products
        .filter((p) => p.company === 'KC' && p.active)
        .flatMap((p) => p.sizes.map((size) => ({
          product_id: p.id, product_name: p.name, size_code: size,
          quantity: db.stock.get(`${p.id}|${size}`) ?? 0,
          sort_order: SIZES[size]?.sort_order ?? 99,
        })))

    case 'orders':
      return db.orders.map((o) => ({
        id: o.id, customer_name: o.customer_name, invoice_number: o.invoice_number,
        notes: o.notes, created_at: o.created_at, status: o.status, allocate_on: o.allocate_on,
        no_pallet: o.no_pallet, ship_to: o.ship_to, purchase_order: o.purchase_order,
        freight_company: o.freight_company, carrier: o.carrier, booked_via: o.booked_via,
        wrapped_at: o.wrapped_at, wrapped_by: o.wrapped_by,
        order_rebook_warnings: db.rebookWarnings.filter((w) => w.order_id === o.id).map((w) => ({
          freight_company: w.freight_company, carrier: w.carrier, consignment: w.consignment, cleared_at: w.cleared_at,
        })),
        order_freight: (() => {
          const f = db.freight.find((x) => x.order_id === o.id)
          return f ? { ...f, measured: measured(f.pallets) } : null
        })(),
        order_lines: db.lines.filter((l) => l.order_id === o.id).map((l) => ({
          product_id: l.product_id, size_code: l.size_code,
          qty_needed: l.qty_needed, qty_allocated: l.qty_allocated, is_empty: l.is_empty,
          products: { name: db.products.find((p) => p.id === l.product_id)?.name ?? '' },
          sizes: { box_weight_kg: SIZES[l.size_code]?.box_weight_kg ?? 0 },
        })),
      }))

    case 'shifts':
      return db.shifts.map((s) => ({
        id: s.id, user_id: s.user_id, work_date: s.work_date,
        time_in: s.time_in, time_out: s.time_out,
        total_hours: hoursBetween(s.time_in, s.time_out), notes: s.notes,
        users: { name: db.users.find((u) => u.id === s.user_id)?.name ?? '' },
      }))

    case 'manufacturing_records':
      return db.manufacturing.map((m) => ({
        id: m.id, company: m.company, made_on: m.made_on, product_id: m.product_id,
        size_code: m.size_code, quantity: m.quantity, source: m.source, actor: m.actor, created_at: m.created_at,
        products: { name: db.products.find((p) => p.id === m.product_id)?.name ?? '' },
        users: m.actor ? { name: userName(m.actor) } : null,
      }))

    case 'stock_checks':
      return db.stockChecks.map((c) => ({
        id: c.id, started_at: c.started_at, finished_at: c.finished_at, unchecked: c.unchecked,
        started: c.started_by ? { name: userName(c.started_by) } : null,
        finished: c.finished_by ? { name: userName(c.finished_by) } : null,
        stock_check_items: c.items.map((i) => ({
          ...i, products: { name: db.products.find((p) => p.id === i.product_id)?.name ?? '' },
          users: i.checked_by ? { name: userName(i.checked_by) } : null,
        })),
      }))

    case 'customer_freight_destinations':
      return [...db.destinations].map(([customer_key, destination]) => ({ customer_key, destination }))

    case 'order_archive':
      return db.archive.map((a) => ({
        id: a.id, customer_name: a.customer_name, invoice_number: a.invoice_number, ordered_on: a.ordered_on,
        order_archive_lines: a.lines.map((l) => ({
          product_id: l.product_id, product_name: l.product_name, size_code: l.size_code, qty_needed: l.qty_needed, is_empty: l.is_empty,
        })),
      }))

    case 'sizes':
      return Object.entries(SIZES).map(([code, v]) => ({ code, ...v }))

    case 'freight_consignments':
      return db.consignments.map((c) => ({
        ...c, pending_ids: [...c.pending_ids],
        freight_consignment_links: db.links.filter((l) => l.carrier_id === c.carrier_id).map((l) => ({ ...l })),
      }))

    case 'freight_sync_runs':
      return db.syncRuns.map((r) => ({ ...r }))

    default:
      throw new Error(`demo: no such table "${table}"`)
  }
}

// ------------------------------------------------------------- query builder
type Filter = (r: Record<string, unknown>) => boolean

/* eslint-disable @typescript-eslint/no-explicit-any */
// This shim stands in for a network boundary, so rows are loosely typed and
// every caller narrows the shape it wants — exactly as they do against the real
// PostgREST responses.
type Row = Record<string, any>
type ListResult = { data: Row[]; error: any; count?: number }
type OneResult = { data: Row | null; error: any }

/** `.single()` resolves to one row rather than a list, so it gets its own
 *  thenable instead of widening the list type for everybody. */
class SingleQuery implements PromiseLike<OneResult> {
  private inner: Query
  private maybe: boolean
  /** `maybe`: maybeSingle(), where no row is an answer (null) rather than an error. */
  constructor(inner: Query, maybe = false) { this.inner = inner; this.maybe = maybe }
  then<A, B>(res?: ((v: OneResult) => A | PromiseLike<A>) | null,
             rej?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    const { data, error } = this.inner.rows()
    const one: OneResult = data.length === 1
      ? { data: data[0], error: null }
      : this.maybe && data.length === 0 ? { data: null, error: null }
      : { data: null, error: error ?? { message: 'no rows', code: 'PGRST116' } }
    return Promise.resolve(one).then(res, rej)
  }
}

class Query implements PromiseLike<ListResult> {
  private table: string
  private filters: Filter[] = []
  private sorts: { col: string; asc: boolean }[] = []
  private cap: number | null = null
  private window: [number, number] | null = null

  constructor(table: string) { this.table = table }

  select(_cols?: string) { return this }
  eq(col: string, v: unknown) { this.filters.push((r) => r[col] === v); return this }
  neq(col: string, v: unknown) { this.filters.push((r) => r[col] !== v); return this }
  in(col: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[col])); return this }
  gte(col: string, v: string) { this.filters.push((r) => String(r[col]) >= v); return this }
  lte(col: string, v: string) { this.filters.push((r) => String(r[col]) <= v); return this }
  is(col: string, v: null) { this.filters.push((r) => (r[col] ?? null) === v); return this }
  not(col: string, op: 'is', v: null) { void op; this.filters.push((r) => (r[col] ?? null) !== v); return this }
  /** PostgREST's `or`, for the one shape the app sends: "col.gte.\"v\",json->>key.eq.v". */
  or(expr: string) {
    const parts = expr.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((p) => {
      const m = /^([a-z_]+)(?:->>([a-z_]+))?\.(eq|gte)\.(.*)$/.exec(p.trim())
      if (!m) throw new Error(`demo: unsupported or() term "${p}"`)
      const [, col, key, op, raw] = m
      const v = raw.replace(/^"|"$/g, '')
      return (r: Record<string, unknown>) => {
        const x = key ? (r[col] as Record<string, unknown> | null)?.[key] : r[col]
        return op === 'eq' ? String(x) === v : x != null && String(x) >= v
      }
    })
    this.filters.push((r) => parts.some((f) => f(r)))
    return this
  }
  range(from: number, to: number) { this.window = [from, to]; return this }
  limit(n: number) { this.cap = n; return this }
  single() { return new SingleQuery(this) }
  maybeSingle() { return new SingleQuery(this, true) }
  order(cols: string, opts?: { ascending?: boolean }) {
    // PostgREST accepts "a, b" in one call; the app uses both forms.
    for (const c of cols.split(',').map((s) => s.trim()).filter(Boolean)) {
      this.sorts.push({ col: c, asc: opts?.ascending !== false })
    }
    return this
  }

  /** Applied filters and sorts, shared with SingleQuery. */
  rows(): ListResult {
    let rows: Row[] = rowsFor(this.table).filter((r) => this.filters.every((f) => f(r)))
    for (const s of [...this.sorts].reverse()) {
      rows = [...rows].sort((a, b) => {
        const x = a[s.col], y = b[s.col]
        const c = x === y ? 0 : (x as never) < (y as never) ? -1 : 1
        return s.asc ? c : -c
      })
    }
    if (this.window) rows = rows.slice(this.window[0], this.window[1] + 1)
    if (this.cap !== null) rows = rows.slice(0, this.cap)
    return { data: rows, error: null, count: rows.length }
  }

  then<A, B>(res?: ((v: ListResult) => A | PromiseLike<A>) | null,
             rej?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.rows()).then(res, rej)
  }
}

// ------------------------------------------------------------------- writers
function upsert(table: string, values: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string }) {
  const rows = Array.isArray(values) ? values : [values]
  if (table !== 'shifts') throw new Error(`demo: upsert not supported on "${table}"`)
  for (const v of rows) {
    const uid = String(v.user_id), date = String(v.work_date)
    const timeIn = (v.time_in as string) ?? null
    const timeOut = (v.time_out as string) ?? null
    // The real table has a check constraint; without it the demo would accept
    // an overnight shift the production app rejects.
    if (hoursBetween(timeIn, timeOut) === null) {
      return Promise.resolve({ data: null, error: { message: 'shifts_out_after_in', code: '23514' } })
    }
    const existing = db.shifts.find((s) => s.user_id === uid && s.work_date === date)
    const notes = typeof v.notes === 'string' && v.notes.trim() !== '' ? v.notes.trim() : null
    if (existing) { existing.time_in = timeIn; existing.time_out = timeOut; existing.notes = notes }
    else db.shifts.push({ id: `shf-x${db.shifts.length}`, user_id: uid, work_date: date, time_in: timeIn, time_out: timeOut, notes })
  }
  void opts
  return Promise.resolve({ data: null, error: null })
}

function del(table: string) {
  const q = {
    _f: [] as Filter[],
    eq(col: string, v: unknown) { q._f.push((r) => r[col] === v); return q },
    then<A>(res?: (v: { data: null; error: null }) => A) {
      if (table === 'shifts') db.shifts = db.shifts.filter((s) => !q._f.every((f) => f(s as never)))
      return Promise.resolve({ data: null, error: null }).then(res)
    },
  }
  return q
}

// ---------------------------------------------------------------------- auth
type Session = { access_token: string; refresh_token: string; user: { id: string } } | null
let session: Session = null
const listeners: ((event: string, s: Session) => void)[] = []
const emit = (event: string) => { for (const cb of listeners) cb(event, session) }

export type DemoLogin =
  | { ok: true; user: { id: string; name: string; role: string } }
  | { ok: false }

/** Stands in for the login Edge Function. Any active user's PIN works. */
export function demoSignIn(pin: string): DemoLogin {
  const u = db.users.find((x) => x.active && x.pin === pin)
  if (!u) return { ok: false }
  actorId = u.id
  session = { access_token: `demo-${u.id}`, refresh_token: `demo-${u.id}`, user: { id: u.id } }
  emit('SIGNED_IN')
  return { ok: true, user: { id: u.id, name: u.name, role: u.role } }
}

export const supabase = {
  from(table: string) {
    return {
      select: (cols?: string) => new Query(table).select(cols),
      insert: (v: Record<string, unknown> | Record<string, unknown>[]) => upsert(table, v),
      upsert: (v: Record<string, unknown> | Record<string, unknown>[], o?: { onConflict?: string }) => upsert(table, v, o),
      delete: () => del(table),
    }
  },

  rpc(name: string, args: Record<string, unknown> = {}): Promise<{ data: any; error: any }> {
    if (!actorId) return Promise.resolve({ data: { ok: false, error_code: 'FORBIDDEN' }, error: null })
    const ctx: Ctx = { db, actorId }
    try {
      return Promise.resolve({ data: callRpc(ctx, name, args) as any, error: null })
    } catch (e) {
      return Promise.resolve({ data: null, error: { message: String(e) } })
    }
  },

  auth: {
    getSession: () => Promise.resolve({ data: { session } }),
    setSession: (_s: unknown) => Promise.resolve({ data: { session }, error: null }),
    signOut: () => { session = null; actorId = null; emit('SIGNED_OUT'); return Promise.resolve({}) },
    onAuthStateChange: (cb: (event: string, s: Session) => void) => {
      listeners.push(cb)
      return { data: { subscription: { unsubscribe: () => {
        const i = listeners.indexOf(cb)
        if (i >= 0) listeners.splice(i, 1)
      } } } }
    },
  },

  // Realtime is how the production app keeps two phones in step. In the demo
  // there is only ever one visitor per world, so there is nothing to sync.
  channel: (_topic: string) => {
    const ch = { on: (..._args: unknown[]) => ch, subscribe: () => ch }
    return ch as unknown as RealtimeChannel
  },
  removeChannel: (_ch: unknown) => Promise.resolve('ok'),
}
