import type { Order } from './orders'
import type { StockRow } from './stock'

export type WaitingOrder = {
  order_id: string; customer_name: string; invoice_number: string | null
  created_at: string; short: number
}

export type ToMakeRow = {
  product_id: string; product_name: string; size_code: string
  outstanding: number; in_stock: number; make: number
  orders: WaitingOrder[]
}

// Mirrors sizes.sort_order, so rows read smallest-to-largest like the catalogue.
const SIZE_ORDER = ['500ml', '750ml', '1L', '5L', '10L', '20L']
const sizeRank = (code: string) => {
  const i = SIZE_ORDER.indexOf(code)
  return i === -1 ? SIZE_ORDER.length : i
}

/**
 * What needs manufacturing across in-progress orders, per product+size.
 *
 * `make` is net of live stock, because the shelf can cover part of the shortfall
 * without anything being made. Rows where stock covers everything are dropped —
 * there is nothing to manufacture. Empty-bottle lines never appear: they are
 * written fully allocated, so they have no shortfall.
 */
export function toManufactureRows(orders: Order[], stock: StockRow[]): ToMakeRow[] {
  const byKey = new Map<string, ToMakeRow>()

  for (const o of orders) {
    for (const l of o.lines) {
      if (l.is_empty) continue
      const short = l.qty_needed - l.qty_allocated
      if (short <= 0) continue

      const key = `${l.product_id}:${l.size_code}`
      let row = byKey.get(key)
      if (!row) {
        row = {
          product_id: l.product_id, product_name: l.product_name, size_code: l.size_code,
          outstanding: 0, in_stock: 0, make: 0, orders: [],
        }
        byKey.set(key, row)
      }
      row.outstanding += short
      row.orders.push({
        order_id: o.id, customer_name: o.customer_name, invoice_number: o.invoice_number,
        created_at: o.created_at, short,
      })
    }
  }

  const rows: ToMakeRow[] = []
  for (const row of byKey.values()) {
    row.in_stock = stock.find((s) => s.product_id === row.product_id && s.size_code === row.size_code)?.quantity ?? 0
    row.make = Math.max(0, row.outstanding - row.in_stock)
    if (row.make === 0) continue
    row.orders.sort((a, b) => a.created_at.localeCompare(b.created_at))
    rows.push(row)
  }

  return rows.sort((a, b) =>
    a.product_name.localeCompare(b.product_name) || sizeRank(a.size_code) - sizeRank(b.size_code))
}
