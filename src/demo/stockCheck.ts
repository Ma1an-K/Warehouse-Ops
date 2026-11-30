/**
 * The weekly stock check, hand-ported from 0053_stock_check.sql.
 *
 * One check is open at a time. The first row anybody ticks opens it; a tick
 * that fails closes it again, so a refused first answer leaves no empty check
 * behind. Every fix goes through the same stock functions the rest of the app
 * uses, so a correction here is a correction everywhere.
 */
import type { Rpc, StockCheck } from './types'
import { recordManufacture, setStockQuantity, type Ctx } from './rpc'

let seq = 0
const ok = (extra: Record<string, unknown> = {}): Rpc => ({ ok: true, ...extra })
const fail = (code: string, extra: Record<string, unknown> = {}): Rpc => ({ ok: false, error_code: code, ...extra })

type Target = { p_product: string; p_size: string; p_position: number; p_check?: string | null }

/** _stock_check_for: the open check (a named one must be it), or a new one when none is named. */
function checkFor(ctx: Ctx, named: string | null | undefined): { check: StockCheck | null; created: boolean } {
  const open = ctx.db.stockChecks.find((c) => c.finished_at === null) ?? null
  if (named) return { check: open && open.id === named ? open : null, created: false }
  if (open) return { check: open, created: false }
  const check: StockCheck = {
    id: `chk-x${(++seq).toString(36)}`, started_by: ctx.actorId, started_at: new Date().toISOString(),
    finished_by: null, finished_at: null, unchecked: null, items: [],
  }
  ctx.db.stockChecks.push(check)
  return { check, created: true }
}

const actorActive = (ctx: Ctx) => ctx.db.users.some((u) => u.id === ctx.actorId && u.active)
const drop = (ctx: Ctx, c: StockCheck) => { ctx.db.stockChecks = ctx.db.stockChecks.filter((x) => x !== c) }
const itemOf = (c: StockCheck, pid: string, size: string) => c.items.find((i) => i.product_id === pid && i.size_code === size)
const onHand = (ctx: Ctx, pid: string, size: string) => ctx.db.stock.get(`${pid}|${size}`) ?? 0
const sellable = (ctx: Ctx, pid: string, size: string) =>
  ctx.db.products.some((p) => p.id === pid && p.active && p.company === 'KC' && p.sizes.includes(size))

function correct(ctx: Ctx, a: Target & { p_expected_qty: number }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  const { check, created } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  let failed: Rpc | null = null
  const current = onHand(ctx, a.p_product, a.p_size)
  if (!sellable(ctx, a.p_product, a.p_size)) failed = fail('BAD_TARGET')
  else if (current !== a.p_expected_qty) failed = fail('STOCK_CHANGED', { detail: String(current) })
  else if (itemOf(check, a.p_product, a.p_size)?.result === 'incorrect') failed = fail('HAS_FIX')
  if (failed) { if (created) drop(ctx, check); return failed }
  if (!itemOf(check, a.p_product, a.p_size)) {
    check.items.push({
      product_id: a.p_product, size_code: a.p_size, position: a.p_position, result: 'correct',
      qty_seen: current, qty_set: null, manufactured: 0, checked_by: ctx.actorId, checked_at: new Date().toISOString(),
    })
  }
  return ok({ check_id: check.id })
}

function setQuantity(ctx: Ctx, a: Target & { p_new_qty: number; p_expected_qty: number }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  const { check, created } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  const r = setStockQuantity(ctx, { p_product: a.p_product, p_size: a.p_size, p_new_qty: a.p_new_qty, p_expected_qty: a.p_expected_qty })
  if (!r.ok) { if (created) drop(ctx, check); return r }
  const it = itemOf(check, a.p_product, a.p_size)
  if (it) { it.result = 'incorrect'; it.qty_set = a.p_new_qty }
  else {
    check.items.push({
      product_id: a.p_product, size_code: a.p_size, position: a.p_position, result: 'incorrect',
      qty_seen: a.p_expected_qty, qty_set: a.p_new_qty, manufactured: 0, checked_by: ctx.actorId, checked_at: new Date().toISOString(),
    })
  }
  return ok({ check_id: check.id })
}

function manufacture(ctx: Ctx, a: Target & { p_qty: number }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  const { check, created } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  const before = onHand(ctx, a.p_product, a.p_size)
  const r = recordManufacture(ctx, { p_product: a.p_product, p_size: a.p_size, p_qty: a.p_qty, p_order_ids: [] })
  if (!r.ok) { if (created) drop(ctx, check); return r }
  const it = itemOf(check, a.p_product, a.p_size)
  if (it) { it.result = 'incorrect'; it.manufactured += a.p_qty }
  else {
    check.items.push({
      product_id: a.p_product, size_code: a.p_size, position: a.p_position, result: 'incorrect',
      qty_seen: before, qty_set: null, manufactured: a.p_qty, checked_by: ctx.actorId, checked_at: new Date().toISOString(),
    })
  }
  return ok({ check_id: check.id })
}

function uncheck(ctx: Ctx, a: { p_check: string | null; p_product: string; p_size: string }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  if (!a.p_check) return fail('CHECK_CLOSED')
  const { check } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  if (itemOf(check, a.p_product, a.p_size)?.result === 'incorrect') return fail('HAS_FIX')
  check.items = check.items.filter((i) => !(i.product_id === a.p_product && i.size_code === a.p_size))
  return ok()
}

function finish(ctx: Ctx, a: { p_check: string | null; p_unchecked: unknown }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  if (!a.p_check) return fail('CHECK_CLOSED')
  const { check } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  if (check.items.length === 0) return fail('EMPTY_CHECK')
  check.finished_by = ctx.actorId
  check.finished_at = new Date().toISOString()
  check.unchecked = Array.isArray(a.p_unchecked) ? a.p_unchecked as StockCheck['unchecked'] : []
  return ok()
}

function discard(ctx: Ctx, a: { p_check: string | null }): Rpc {
  if (!actorActive(ctx)) return fail('FORBIDDEN')
  if (!a.p_check) return fail('CHECK_CLOSED')
  const { check } = checkFor(ctx, a.p_check)
  if (!check) return fail('CHECK_CLOSED')
  drop(ctx, check)
  return ok()
}

export function stockCheckRpc(ctx: Ctx, name: string, args: Record<string, unknown>): unknown {
  const a = args as never
  switch (name) {
    case 'stock_check_correct': return correct(ctx, a)
    case 'stock_check_set_quantity': return setQuantity(ctx, a)
    case 'stock_check_manufacture': return manufacture(ctx, a)
    case 'stock_check_uncheck': return uncheck(ctx, a)
    case 'finish_stock_check': return finish(ctx, a)
    case 'discard_stock_check': return discard(ctx, a)
    default: return undefined
  }
}
