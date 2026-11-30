/**
 * The demo's business logic.
 *
 * These are hand-ported from the SQL functions in supabase/migrations — same
 * rules, same error codes, same order of validation. The point of the demo is
 * that the app behaves exactly as it does in production, so a rule bent here
 * would be a lie about the real system.
 *
 * The two rules worth knowing before reading:
 *
 *   1. WRAPPING fills any shortfall from stock, and whatever is still short is
 *      recorded as manufactured today. A pallet that shipped complete contained
 *      boxes somebody made and forgot to record.
 *   2. MANUFACTURING fills whole orders or none. A part-filled pallet cannot
 *      ship, so half-filling two orders strands both.
 */
import type { DemoDb, MovementReason, Role, Rpc, ShipTo } from './types'
import { freightRpc } from './freight'
import { stockCheckRpc } from './stockCheck'
import { melbourneToday } from './seed'
import { autoBook, palletRows, putPallets, recordShipment, unbook } from './freight'
import type { Pallet } from './types'

let seq = 0
const nid = (p: string) => `${p}-x${(++seq).toString(36)}`

const ok = (extra: Record<string, unknown> = {}): Rpc => ({ ok: true, ...extra })
const fail = (code: string, extra: Record<string, unknown> = {}): Rpc =>
  ({ ok: false, error_code: code, ...extra })

export type Ctx = { db: DemoDb; actorId: string }

// Argument shapes, named rather than inlined into each signature — these
// mirror the SQL functions' parameters, prefix and all, because the app calls
// them by name.
type NewLine = { product_id: string; size_code: string; qty: number; empty?: boolean }
type EditLine = {
  product_id: string
  size_code: string
  qty_needed: number
  qty_allocated: number
  is_empty?: boolean
}
type CreateOrderArgs = {
  p_customer: string
  p_invoice: string | null
  p_allocate: boolean
  p_lines: NewLine[]
  p_notes: string | null
  p_ship_to?: unknown
  p_purchase_order?: string | null
}
type EditOrderArgs = {
  p_order: string
  p_customer: string
  p_invoice: string | null
  p_lines: EditLine[]
  p_notes: string | null
  p_ship_to?: unknown
  p_purchase_order?: string | null
}
type ManufactureArgs = { p_product: string; p_size: string; p_qty: number; p_order_ids: string[] }
type StockArgs = { p_product: string; p_size: string; p_new_qty: number; p_expected_qty: number }
type ProductArgs = {
  p_id: string
  p_name: string
  p_colour_hex: string
  p_add_sizes: string[]
  p_remove_sizes: string[]
}

/** _clean_ship_to: trimmed and capped, or null when there is no suburb or postcode. */
export function cleanShipTo(p: unknown): ShipTo | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null
  const o = p as Record<string, unknown>
  const t = (k: string, max: number) => (typeof o[k] === 'string' ? (o[k] as string).trim().slice(0, max) : '')
  const s = { name: t('name', 200), street: t('street', 200), suburb: t('suburb', 100), state: t('state', 10), postcode: t('postcode', 10) }
  return s.suburb === '' && s.postcode === '' ? null : s
}
/** _clean_po */
export const cleanPo = (p: unknown): string | null => (typeof p === 'string' ? p.trim().slice(0, 50) : '') || null

/** Fresh order columns beyond the ones a new order sets itself. */
export const ORDER_DEFAULTS = {
  wrapped_at: null, wrapped_by: null, sent_at: null, no_pallet: false, booked_at: null,
  freight_company: null, carrier: null, booked_via: null, auto_book_off: false,
} as const

const key = (pid: string, size: string) => `${pid}|${size}`
const onHand = (db: DemoDb, pid: string, size: string) => db.stock.get(key(pid, size)) ?? 0

/** Moves boxes on or off the shelf and writes the audit row that explains why. */
function move(
  db: DemoDb, pid: string, size: string,
  delta: number, reason: MovementReason, orderId: string | null, actor: string,
) {
  db.stock.set(key(pid, size), Math.max(0, onHand(db, pid, size) + delta))
  db.movements.push({
    id: nid('mv'), product_id: pid, size_code: size, delta, reason,
    order_id: orderId, actor, created_at: new Date().toISOString(),
  })
}

const isAdmin = (ctx: Ctx) => {
  const u = ctx.db.users.find((x) => x.id === ctx.actorId)
  return u?.role === 'admin' || u?.role === 'owner'
}
const isOwner = (ctx: Ctx) => ctx.db.users.find((x) => x.id === ctx.actorId)?.role === 'owner'

const sellable = (db: DemoDb, pid: string, size: string) =>
  db.products.some((p) => p.id === pid && p.active && p.company === 'KC' && p.sizes.includes(size))

// --------------------------------------------------------------------- orders

function createOrder(ctx: Ctx, a: CreateOrderArgs): Rpc {
  const { db } = ctx
  const customer = (a.p_customer ?? '').trim()
  if (!customer) return fail('NAME_REQUIRED')
  if (!a.p_lines?.length) return fail('NO_LINES')

  // Validate every line before writing any of them — the SQL does the same,
  // because a plpgsql `return` does not undo writes already made.
  const seen = new Set<string>()
  for (const l of a.p_lines) {
    if (!l.qty || l.qty <= 0) return fail('BAD_LINE')
    if (!sellable(db, l.product_id, l.size_code)) return fail('BAD_LINE')
    const k = `${l.product_id}|${l.size_code}|${Boolean(l.empty)}`
    if (seen.has(k)) return fail('DUP_LINE')
    seen.add(k)
  }

  const orderId = nid('ord')
  db.orders.push({
    id: orderId, customer_name: customer,
    invoice_number: (a.p_invoice ?? '').trim() || null,
    status: 'in_progress', allocate_on: Boolean(a.p_allocate),
    notes: (a.p_notes ?? '').trim() || null,
    created_at: new Date().toISOString(), ...ORDER_DEFAULTS,
    ship_to: cleanShipTo(a.p_ship_to), purchase_order: cleanPo(a.p_purchase_order),
  })

  for (const l of a.p_lines) {
    const empty = Boolean(l.empty)
    // Empties are notional: never stocked, never made, always full.
    let allocated = empty ? l.qty : 0
    if (!empty && a.p_allocate) {
      allocated = Math.min(l.qty, onHand(db, l.product_id, l.size_code))
      if (allocated > 0) move(db, l.product_id, l.size_code, -allocated, 'scan', orderId, ctx.actorId)
    }
    db.lines.push({
      id: nid('lin'), order_id: orderId, product_id: l.product_id, size_code: l.size_code,
      qty_needed: l.qty, qty_allocated: allocated, is_empty: empty,
    })
  }
  return ok({ order_id: orderId })
}

function editOrder(ctx: Ctx, a: EditOrderArgs): Rpc {
  const { db } = ctx
  const order = db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status !== 'in_progress') return fail('BAD_STATE')
  const customer = (a.p_customer ?? '').trim()
  if (!customer) return fail('NAME_REQUIRED')
  if (!a.p_lines?.length) return fail('NO_LINES')

  const seen = new Set<string>()
  for (const l of a.p_lines) {
    if (!l.qty_needed || l.qty_needed <= 0) return fail('BAD_LINE')
    if (l.qty_allocated < 0 || l.qty_allocated > l.qty_needed) return fail('BAD_LINE')
    if (!sellable(db, l.product_id, l.size_code)) return fail('BAD_LINE')
    const k = `${l.product_id}|${l.size_code}`
    if (seen.has(k)) return fail('DUP_LINE')
    seen.add(k)
  }

  const mine = db.lines.filter((l) => l.order_id === order.id)

  // 1. lines dropped from the payload give their boxes back, then go
  for (const l of mine) {
    if (seen.has(`${l.product_id}|${l.size_code}`)) continue
    if (!l.is_empty && l.qty_allocated > 0) {
      move(db, l.product_id, l.size_code, l.qty_allocated, 'correction', order.id, ctx.actorId)
    }
    db.lines.splice(db.lines.indexOf(l), 1)
  }

  // 2. decreases return boxes before anybody takes any
  for (const want of a.p_lines) {
    const cur = db.lines.find((l) => l.order_id === order.id
      && l.product_id === want.product_id && l.size_code === want.size_code)
    if (cur && want.qty_allocated < cur.qty_allocated) {
      const give = cur.qty_allocated - want.qty_allocated
      if (!cur.is_empty) move(db, cur.product_id, cur.size_code, give, 'correction', order.id, ctx.actorId)
      cur.qty_allocated = want.qty_allocated
    }
  }

  // 3. inserts, quantity changes, and increases
  // Reported back so the form can say what it could not cover, rather than
  // silently allocating less than the person asked for.
  const shortfalls: { product_name: string; size: string; requested: number; allocated: number }[] = []
  for (const want of a.p_lines) {
    let cur = db.lines.find((l) => l.order_id === order.id
      && l.product_id === want.product_id && l.size_code === want.size_code)
    if (!cur) {
      cur = {
        id: nid('lin'), order_id: order.id, product_id: want.product_id, size_code: want.size_code,
        qty_needed: want.qty_needed, qty_allocated: 0, is_empty: Boolean(want.is_empty),
      }
      db.lines.push(cur)
    } else {
      cur.qty_needed = want.qty_needed
    }
    if (want.qty_allocated > cur.qty_allocated) {
      let take = want.qty_allocated - cur.qty_allocated
      if (!cur.is_empty) {
        const have = onHand(db, cur.product_id, cur.size_code)
        if (take > have) {
          shortfalls.push({
            product_name: db.products.find((p) => p.id === cur!.product_id)?.name ?? '',
            size: cur.size_code, requested: want.qty_allocated, allocated: cur.qty_allocated + have,
          })
          take = have
        }
        if (take > 0) move(db, cur.product_id, cur.size_code, -take, 'scan', order.id, ctx.actorId)
      }
      cur.qty_allocated += take
    }
  }

  order.customer_name = customer
  order.invoice_number = (a.p_invoice ?? '').trim() || null
  order.notes = (a.p_notes ?? '').trim() || null
  // Not sent leaves it as it was; sent is the new value, blank included.
  if (a.p_ship_to != null) order.ship_to = cleanShipTo(a.p_ship_to)
  if (a.p_purchase_order != null) order.purchase_order = cleanPo(a.p_purchase_order)
  return ok({ shortfalls })
}

function reconcilePlan(db: DemoDb, orderId: string) {
  const short = db.lines
    .filter((l) => l.order_id === orderId && l.qty_allocated < l.qty_needed)
    .map((l) => {
      const gap = l.qty_needed - l.qty_allocated
      const have = l.is_empty ? gap : onHand(db, l.product_id, l.size_code)
      const fromStock = Math.min(gap, have)
      return {
        product_id: l.product_id,
        product_name: db.products.find((p) => p.id === l.product_id)?.name ?? '',
        size: l.size_code,
        from_stock: fromStock,
        to_manufacture: gap - fromStock,
      }
    })
  return {
    already_full: short.length === 0,
    needs_manufacture: short.some((s) => s.to_manufacture > 0),
    from_stock: short.filter((s) => s.from_stock > 0).map((s) => ({ product_id: s.product_id, product_name: s.product_name, size: s.size, qty: s.from_stock })),
    to_manufacture: short.filter((s) => s.to_manufacture > 0).map((s) => ({ product_id: s.product_id, product_name: s.product_name, size: s.size, qty: s.to_manufacture })),
  }
}

function wrapOrder(ctx: Ctx, a: { p_order: string; p_no_pallet?: boolean; p_pallets?: unknown }): Rpc {
  const { db } = ctx
  const order = db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status !== 'in_progress') return fail('BAD_STATE')
  const noPallet = Boolean(a.p_no_pallet)
  let rows: Pallet[] | null = null
  if (a.p_pallets != null) {
    rows = palletRows(a.p_pallets)
    if (rows === null || (noPallet && rows.length > 0)) return fail('BAD_PALLET')
  }

  for (const l of db.lines.filter((x) => x.order_id === order.id && x.qty_allocated < x.qty_needed)) {
    let gap = l.qty_needed - l.qty_allocated
    if (!l.is_empty) {
      const take = Math.min(gap, onHand(db, l.product_id, l.size_code))
      if (take > 0) {
        move(db, l.product_id, l.size_code, -take, 'wrap', order.id, ctx.actorId)
        l.qty_allocated += take
        gap -= take
      }
    }
    if (gap > 0) {
      // The pallet went out complete, so those boxes existed. Record the
      // production rather than let the books show goods that never were.
      db.manufacturing.push({
        id: nid('mfg'), company: 'KC', made_on: melbourneToday(),
        product_id: l.product_id, size_code: l.size_code, quantity: gap,
        source: 'wrap_inferred', actor: ctx.actorId, created_at: new Date().toISOString(),
      })
      l.qty_allocated = l.qty_needed
    }
  }

  order.status = 'wrapped'
  order.wrapped_at = new Date().toISOString()
  order.wrapped_by = ctx.actorId
  order.no_pallet = noPallet
  if (rows !== null && !noPallet) {
    if (rows.length > 0) putPallets(db, order.id, rows)
    else { const f = db.freight.find((x) => x.order_id === order.id); if (f) f.pallets = [] }
  }
  autoBook(db, order)
  return ok()
}

function unwrapOrder(ctx: Ctx, a: { p_order: string; p_booked?: boolean }): Rpc {
  const order = ctx.db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status === 'booked') {
    if (!a.p_booked) return fail('BOOKED')
    return unbook(ctx, order.id, 'in_progress')
  }
  if (order.status !== 'wrapped') return fail('BAD_STATE')
  order.status = 'in_progress'
  order.wrapped_at = null
  order.wrapped_by = null
  return ok()
}

function sendOrder(ctx: Ctx, a: { p_order: string }): Rpc {
  const { db } = ctx
  const order = db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status !== 'booked') return fail('BAD_STATE')
  order.sent_at = new Date().toISOString()
  sendOut(db, order)
  return ok()
}

/** _archive_order + _record_shipment + the delete: what every way of sending an order out ends with. */
export function sendOut(db: DemoDb, order: DemoDb['orders'][number], consignment: string | null = null) {
  recordShipment(db, order, consignment)
  // Sending moves the order to the archive and out of the working set, so the
  // Orders page stays a list of work on the floor.
  const mine = db.lines.filter((l) => l.order_id === order.id)
  db.archive.push({
    id: nid('arc'), source_id: order.id, customer_name: order.customer_name,
    invoice_number: order.invoice_number, notes: order.notes,
    ordered_on: order.created_at.slice(0, 10), sent_at: order.sent_at ?? new Date().toISOString(), origin: 'app',
    purchase_order: order.purchase_order,
    lines: mine.map((l) => ({
      product_id: l.product_id,
      product_name: db.products.find((p) => p.id === l.product_id)?.name ?? '',
      size_code: l.size_code, qty_needed: l.qty_needed, qty_allocated: l.qty_allocated, is_empty: l.is_empty,
    })),
  })
  db.lines = db.lines.filter((l) => l.order_id !== order.id)
  db.orders.splice(db.orders.indexOf(order), 1)
}

function deleteOrder(ctx: Ctx, a: { p_order: string }): Rpc {
  const { db } = ctx
  const order = db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status === 'completed') return fail('BAD_STATE')
  for (const l of db.lines.filter((x) => x.order_id === order.id)) {
    // Empties were never boxes, so returning them would invent stock.
    if (!l.is_empty && l.qty_allocated > 0) move(db, l.product_id, l.size_code, l.qty_allocated, 'delete', order.id, ctx.actorId)
  }
  db.lines = db.lines.filter((l) => l.order_id !== order.id)
  db.freight = db.freight.filter((f) => f.order_id !== order.id)
  db.rebookWarnings = db.rebookWarnings.filter((w) => w.order_id !== order.id)
  db.orders.splice(db.orders.indexOf(order), 1)
  return ok()
}

function allocateFromStock(ctx: Ctx, a: { p_order: string; p_product: string; p_size: string }): Rpc {
  const { db } = ctx
  const order = db.orders.find((o) => o.id === a.p_order)
  if (!order) return fail('NOT_FOUND')
  if (order.status !== 'in_progress') return fail('BAD_STATE')
  const line = db.lines.find((l) => l.order_id === order.id
    && l.product_id === a.p_product && l.size_code === a.p_size)
  if (!line) return fail('NO_LINE')
  if (line.qty_allocated >= line.qty_needed) return fail('ALREADY_FULL')
  const have = onHand(db, a.p_product, a.p_size)
  if (have <= 0) return fail('NO_STOCK')
  const take = Math.min(line.qty_needed - line.qty_allocated, have)
  move(db, a.p_product, a.p_size, -take, 'scan', order.id, ctx.actorId)
  line.qty_allocated += take
  return ok({ allocated: take })
}

// -------------------------------------------------------------- manufacturing

export function recordManufacture(ctx: Ctx, a: ManufactureArgs): Rpc {
  const { db } = ctx
  if (!a.p_qty || a.p_qty <= 0) return fail('BAD_QTY')
  if (!sellable(db, a.p_product, a.p_size)) return fail('BAD_PRODUCT')
  const ids = a.p_order_ids ?? []
  if (new Set(ids).size !== ids.length) return fail('DUP_ORDER')

  // First pass reads only: every selected order is checked before anything is
  // written, so a stale pick cannot half-apply.
  type Plan = { orderId: string; lineId: string; need: number }
  const plans: Plan[] = []
  let budget = a.p_qty
  for (const oid of ids) {
    const order = db.orders.find((o) => o.id === oid)
    const stale = (reason: string) => fail('STALE_PLAN', {
      order_id: oid, customer_name: order?.customer_name ?? null,
      invoice_number: order?.invoice_number ?? null, reason,
    })
    if (!order || order.status !== 'in_progress') return stale('not_in_progress')
    const line = db.lines.find((l) => l.order_id === oid
      && l.product_id === a.p_product && l.size_code === a.p_size)
    if (!line) return stale('no_line')
    if (line.qty_allocated >= line.qty_needed) return stale('already_full')
    const need = line.qty_needed - line.qty_allocated
    // Whole orders or none: an order that does not fit is skipped, not part-filled.
    if (need > budget) continue
    budget -= need
    plans.push({ orderId: oid, lineId: line.id, need })
  }

  db.manufacturing.push({
    id: nid('mfg'), company: 'KC', made_on: melbourneToday(),
    product_id: a.p_product, size_code: a.p_size, quantity: a.p_qty,
    source: 'manual', actor: ctx.actorId, created_at: new Date().toISOString(),
  })

  let allocated = 0
  for (const p of plans) {
    const line = db.lines.find((l) => l.id === p.lineId)!
    line.qty_allocated += p.need
    allocated += p.need
    db.movements.push({
      id: nid('mv'), product_id: a.p_product, size_code: a.p_size, delta: 0,
      reason: 'manufacture', order_id: p.orderId, actor: ctx.actorId, created_at: new Date().toISOString(),
    })
  }

  // Whatever the orders did not take goes on the shelf.
  const leftover = a.p_qty - allocated
  if (leftover > 0) move(db, a.p_product, a.p_size, leftover, 'manufacture', null, ctx.actorId)
  return ok({ allocated, to_stock: leftover })
}

function recordEmManufacture(ctx: Ctx, a: { p_product: string; p_qty: number }): Rpc {
  const { db } = ctx
  if (!a.p_qty || a.p_qty <= 0) return fail('BAD_QTY')
  if (!db.products.some((p) => p.id === a.p_product && p.active && p.company === 'KH')) return fail('BAD_PRODUCT')
  db.manufacturing.push({
    id: nid('mfg'), company: 'KH', made_on: melbourneToday(),
    product_id: a.p_product, size_code: null, quantity: a.p_qty, source: 'manual', actor: ctx.actorId,
    created_at: new Date().toISOString(),
  })
  return ok()
}

/**
 * Correcting or deleting a recorded run (_amend_manufacture). The shelf moves by
 * the difference, so it must still have the boxes being taken back; runs a wrap
 * inferred belong to that order and stay put.
 */
function amendManufacture(ctx: Ctx, recordId: string, qty: number): Rpc {
  const { db } = ctx
  if (qty == null || qty < 0) return fail('BAD_QTY')
  const rec = db.manufacturing.find((m) => m.id === recordId)
  if (!rec) return fail('NOT_FOUND')
  if (rec.source !== 'manual') return fail('FROM_WRAP')
  const delta = qty - rec.quantity
  if (delta !== 0 && rec.size_code) {
    const current = onHand(db, rec.product_id, rec.size_code)
    if (current + delta < 0) return fail('STOCK_SHORT', { detail: String(current) })
    move(db, rec.product_id, rec.size_code, delta, 'correction', null, ctx.actorId)
  }
  if (qty === 0) db.manufacturing.splice(db.manufacturing.indexOf(rec), 1)
  else rec.quantity = qty
  return ok({ stock_delta: delta })
}

// ---------------------------------------------------------------------- stock

export function setStockQuantity(ctx: Ctx, a: StockArgs): Rpc {
  const { db } = ctx
  if (a.p_new_qty < 0) return fail('NEGATIVE')
  if (!sellable(db, a.p_product, a.p_size)) return fail('BAD_TARGET')
  const current = onHand(db, a.p_product, a.p_size)
  // Optimistic concurrency, exactly as the real function does it.
  if (a.p_expected_qty !== null && a.p_expected_qty !== undefined && current !== a.p_expected_qty) {
    return fail('STOCK_CHANGED', { current, detail: String(current) })
  }
  const delta = a.p_new_qty - current
  if (delta !== 0) move(db, a.p_product, a.p_size, delta, 'manual', null, ctx.actorId)
  return ok({ quantity: a.p_new_qty })
}

// ---------------------------------------------------------------------- users

function changeMyPin(ctx: Ctx, a: { p_current: string; p_new: string }): Rpc {
  const { db } = ctx
  const me = db.users.find((u) => u.id === ctx.actorId)
  if (!me) return fail('FORBIDDEN')
  if (!/^\d{4}$/.test(a.p_new ?? '')) return fail('BAD_PIN')
  if (me.pin !== a.p_current) return fail('WRONG_PIN')
  if (db.users.some((u) => u.active && u.id !== me.id && u.pin === a.p_new)) return fail('PIN_TAKEN')
  me.pin = a.p_new
  return ok()
}

function adminListUsers(ctx: Ctx): Rpc | unknown {
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  return ctx.db.users.map((u) => ({
    id: u.id, name: u.name, role: u.role, active: u.active,
    pin: u.pin, can_log_in: u.active, wrapped_alerts: u.wrapped_alerts,
  }))
}

function adminSetPin(ctx: Ctx, a: { p_user: string; p_pin: string }): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const target = db.users.find((u) => u.id === a.p_user)
  if (!target) return fail('NOT_FOUND')
  if ((target.role === 'admin' || target.role === 'owner') && !isOwner(ctx)) return fail('FORBIDDEN')
  if (!/^\d{4}$/.test(a.p_pin ?? '')) return fail('BAD_PIN')
  if (db.users.some((u) => u.active && u.id !== target.id && u.pin === a.p_pin)) return fail('PIN_TAKEN')
  target.pin = a.p_pin
  return ok()
}

function adminSetRole(ctx: Ctx, a: { p_user: string; p_role: 'employee' | 'admin' | 'owner' }): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const target = db.users.find((u) => u.id === a.p_user)
  if (!target) return fail('NOT_FOUND')
  // Only owners make owners, and only owners re-rank another admin or owner.
  if ((target.role === 'admin' || target.role === 'owner') && !isOwner(ctx)) return fail('FORBIDDEN')
  if (a.p_role === 'owner' && !isOwner(ctx)) return fail('FORBIDDEN')
  if (target.role === 'owner' && a.p_role !== 'owner') {
    const owners = db.users.filter((u) => u.active && u.role === 'owner').length
    if (owners <= 1) return fail('LAST_OWNER')
  }
  target.role = a.p_role
  return ok()
}

/**
 * Creating a person needs an auth account as well as a row, so production does
 * it in an Edge Function rather than an RPC. The demo has neither, so it is a
 * plain insert here — but it keeps the same checks, because the Users screen
 * relies on them to tell somebody why it refused.
 */
function adminCreateUser(ctx: Ctx, a: { name: string; pin: string; role: Role }): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  // Only an owner can mint another owner — the same rule as changing a role.
  if (a.role === 'owner' && !isOwner(ctx)) return fail('FORBIDDEN')
  const name = (a.name ?? '').trim()
  if (!name) return fail('NAME_REQUIRED')
  if (db.users.some((u) => u.active && u.name.toLowerCase() === name.toLowerCase())) return fail('NAME_TAKEN')
  if (!/^\d{4}$/.test(a.pin ?? '')) return fail('BAD_PIN')
  if (db.users.some((u) => u.active && u.pin === a.pin)) return fail('PIN_TAKEN')

  db.users.push({
    id: nid('usr'), name, role: a.role, active: true, pin: a.pin,
    show_in_timesheets: true, wrapped_alerts: false, created_at: new Date().toISOString(),
  })
  return ok()
}

function adminSetTimesheetVisibility(ctx: Ctx, a: { p_user: string; p_show: boolean }): Rpc {
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const target = ctx.db.users.find((u) => u.id === a.p_user)
  if (!target) return fail('NOT_FOUND')
  target.show_in_timesheets = a.p_show
  return ok()
}

// These three raise rather than answer, as their SQL does.
function adminSetActive(ctx: Ctx, a: { p_user: string }, active: boolean): null {
  if (!isAdmin(ctx)) throw new Error('FORBIDDEN')
  const target = ctx.db.users.find((u) => u.id === a.p_user)
  if (!target) return null
  if (!active) {
    if ((target.role === 'admin' || target.role === 'owner') && !isOwner(ctx)) throw new Error('FORBIDDEN')
    if (target.role === 'owner' && ctx.db.users.filter((u) => u.active && u.role === 'owner').length <= 1) throw new Error('LAST_OWNER')
  }
  target.active = active
  return null
}

function adminSetWrappedAlerts(ctx: Ctx, a: { p_user: string; p_on: boolean }): null {
  if (!isAdmin(ctx)) throw new Error('FORBIDDEN')
  const target = ctx.db.users.find((u) => u.id === a.p_user)
  if (target) target.wrapped_alerts = Boolean(a.p_on)
  return null
}

// ------------------------------------------------------------------- products

const HEX = /^#[0-9a-fA-F]{6}$/

function adminCreateProduct(
  ctx: Ctx,
  a: { p_name: string; p_company: 'KC' | 'KH'; p_colour_hex: string; p_sizes: string[] },
): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const name = (a.p_name ?? '').trim()
  if (!name) return fail('NAME_REQUIRED')
  if (db.products.some((p) => p.active && p.company === a.p_company && p.name.toLowerCase() === name.toLowerCase())) return fail('NAME_TAKEN')
  if (a.p_colour_hex && !HEX.test(a.p_colour_hex)) return fail('BAD_COLOUR')
  if (a.p_company === 'KH' && a.p_sizes?.length) return fail('KH_HAS_NO_SIZES')
  if (a.p_company === 'KC' && !a.p_sizes?.length) return fail('SIZES_REQUIRED')
  const id = nid('prd')
  db.products.push({
    id, name, colour_hex: a.p_colour_hex || '#12a47c', company: a.p_company,
    active: true, sizes: [...(a.p_sizes ?? [])], created_at: new Date().toISOString(),
  })
  return ok({ product_id: id })
}

function adminUpdateProduct(ctx: Ctx, a: ProductArgs): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const p = db.products.find((x) => x.id === a.p_id)
  if (!p) return fail('NOT_FOUND')
  const name = (a.p_name ?? '').trim()
  if (!name) return fail('NAME_REQUIRED')
  if (db.products.some((x) => x.active && x.id !== p.id && x.company === p.company && x.name.toLowerCase() === name.toLowerCase())) return fail('NAME_TAKEN')
  if (a.p_colour_hex && !HEX.test(a.p_colour_hex)) return fail('BAD_COLOUR')

  for (const size of a.p_remove_sizes ?? []) {
    // A size cannot leave while stock or an open order still refers to it.
    if (onHand(db, p.id, size) > 0) return fail('SIZE_IN_USE')
    const open = db.lines.some((l) => l.product_id === p.id
      && l.size_code === size
      && db.orders.some((o) => o.id === l.order_id && o.status !== 'completed'))
    if (open) return fail('SIZE_IN_USE')
  }
  p.name = name
  if (a.p_colour_hex) p.colour_hex = a.p_colour_hex
  p.sizes = p.sizes.filter((s) => !(a.p_remove_sizes ?? []).includes(s))
  for (const s of a.p_add_sizes ?? []) if (!p.sizes.includes(s)) p.sizes.push(s)
  if (p.company === 'KC' && p.sizes.length === 0) return fail('SIZES_REQUIRED')
  return ok()
}

function adminDeleteProduct(ctx: Ctx, a: { p_id: string }): Rpc {
  const { db } = ctx
  if (!isAdmin(ctx)) return fail('FORBIDDEN')
  const p = db.products.find((x) => x.id === a.p_id)
  if (!p) return fail('NOT_FOUND')
  const boxes = [...db.stock.entries()].filter(([k, v]) => k.startsWith(`${p.id}|`) && v > 0).length
  const open = db.lines.some((l) => l.product_id === p.id
    && db.orders.some((o) => o.id === l.order_id && o.status !== 'completed'))
  if (boxes > 0 || open) return fail('PRODUCT_IN_USE')
  // Deactivated, never deleted, so history keeps its names.
  p.active = false
  return ok()
}

// -------------------------------------------------------------------- routing

export function callRpc(ctx: Ctx, name: string, args: Record<string, unknown>): unknown {
  const a = args as never
  switch (name) {
    case 'create_order': return createOrder(ctx, a)
    case 'edit_order': return editOrder(ctx, a)
    case 'delete_order': return deleteOrder(ctx, a)
    case 'wrap_order': return wrapOrder(ctx, a)
    case 'wrap_order_plan': {
      const order = ctx.db.orders.find((o) => o.id === (args.p_order as string))
      if (!order) return fail('NOT_FOUND')
      if (order.status !== 'in_progress') return fail('BAD_STATE')
      return ok({ plan: reconcilePlan(ctx.db, order.id) })
    }
    case 'unwrap_order': return unwrapOrder(ctx, a)
    case 'send_order': return sendOrder(ctx, a)
    case 'allocate_from_stock': return allocateFromStock(ctx, a)
    case 'set_stock_quantity': return setStockQuantity(ctx, a)
    case 'record_manufacture': return recordManufacture(ctx, a)
    case 'record_kh_manufacture': return recordEmManufacture(ctx, a)
    case 'change_my_pin': return changeMyPin(ctx, a)
    case 'admin_list_users': return adminListUsers(ctx)
    case 'admin_create_user': return adminCreateUser(ctx, a)
    case 'admin_set_pin': return adminSetPin(ctx, a)
    case 'admin_set_role': return adminSetRole(ctx, a)
    case 'admin_set_timesheet_visibility': return adminSetTimesheetVisibility(ctx, a)
    case 'admin_create_product': return adminCreateProduct(ctx, a)
    case 'admin_update_product': return adminUpdateProduct(ctx, a)
    case 'admin_delete_product': return adminDeleteProduct(ctx, a)
    case 'edit_manufacture': {
      const { p_record, p_qty } = args as { p_record: string; p_qty: number }
      return (p_qty == null || p_qty <= 0) ? fail('BAD_QTY') : amendManufacture(ctx, p_record, p_qty)
    }
    case 'delete_manufacture': return amendManufacture(ctx, (args as { p_record: string }).p_record, 0)
    case 'admin_deactivate_user': return adminSetActive(ctx, a, false)
    case 'admin_reactivate_user': return adminSetActive(ctx, a, true)
    case 'admin_set_wrapped_alerts': return adminSetWrappedAlerts(ctx, a)
    default: {
      const r = freightRpc(ctx, name, a) ?? stockCheckRpc(ctx, name, a)
      if (r === undefined) throw new Error(`demo: no such rpc "${name}"`)
      return r
    }
  }
}
