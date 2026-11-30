import { toManufactureRows } from './toManufacture'
import type { Order } from './orders'
import type { StockRow } from './stock'

const line = (product_id: string, product_name: string, size_code: string, needed: number, allocated: number, is_empty = false) =>
  ({ product_id, product_name, size_code, qty_needed: needed, qty_allocated: allocated, box_weight_kg: 15, is_empty })

const order = (id: string, customer: string, created_at: string, lines: ReturnType<typeof line>[]): Order => ({
  id, customer_name: customer, invoice_number: `INV-${id}`, notes: null, created_at,
  status: 'in_progress', allocate_on: true, no_pallet: false, weight_kg: 0, lines, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null,
})

const stock = (product_id: string, size_code: string, quantity: number): StockRow =>
  ({ product_id, product_name: 'x', size_code, quantity })

test('aggregates the shortfall for one product+size across several orders', () => {
  const rows = toManufactureRows([
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Neutral Floor Wash', '5L', 8, 0)]),
    order('o2', 'Woolies', '2026-01-02', [line('p1', 'Neutral Floor Wash', '5L', 9, 0)]),
    order('o3', 'Metro', '2026-01-03', [line('p1', 'Neutral Floor Wash', '5L', 10, 3)]),
  ], [stock('p1', '5L', 6)])

  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    product_id: 'p1', product_name: 'Neutral Floor Wash', size_code: '5L',
    outstanding: 24, in_stock: 6, make: 18,
  })
})

test('waiting orders come out oldest first with their individual shortfalls', () => {
  const rows = toManufactureRows([
    order('o3', 'Metro', '2026-01-03', [line('p1', 'Floor', '5L', 7, 0)]),
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Floor', '5L', 8, 0)]),
    order('o2', 'Woolies', '2026-01-02', [line('p1', 'Floor', '5L', 9, 0)]),
  ], [])
  expect(rows[0].orders.map((o) => [o.customer_name, o.short])).toEqual([
    ['Kingsmere Supply Partners', 8], ['Woolies', 9], ['Metro', 7],
  ])
})

test('a row is hidden when live stock already covers the outstanding', () => {
  const rows = toManufactureRows(
    [order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Floor', '5L', 8, 0)])],
    [stock('p1', '5L', 8)],
  )
  expect(rows).toEqual([])
})

test('partial stock cover produces the right make amount', () => {
  const rows = toManufactureRows(
    [order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Floor', '5L', 8, 0)])],
    [stock('p1', '5L', 3)],
  )
  expect(rows[0]).toMatchObject({ outstanding: 8, in_stock: 3, make: 5 })
})

test('fully allocated and empty-bottle lines are excluded', () => {
  const rows = toManufactureRows([
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [
      line('p1', 'Floor', '5L', 4, 4),                  // nothing outstanding
      line('p2', 'Toilet Bowl Gel', '750ml', 15, 15, true), // empty bottles
      line('p3', 'Heavy Duty Solvent', '5L', 6, 1),             // the only real shortfall
    ]),
  ], [])
  expect(rows.map((r) => r.product_id)).toEqual(['p3'])
  expect(rows[0].make).toBe(5)
})

test('rows are sorted by product name then by size order', () => {
  const rows = toManufactureRows([
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [
      line('p2', 'Zebra', '1L', 1, 0),
      line('p1', 'Apple', '20L', 1, 0),
      line('p1', 'Apple', '750ml', 1, 0),
      line('p1', 'Apple', '5L', 1, 0),
    ]),
  ], [])
  expect(rows.map((r) => `${r.product_name} ${r.size_code}`)).toEqual([
    'Apple 750ml', 'Apple 5L', 'Apple 20L', 'Zebra 1L',
  ])
})

test('the same product at two sizes yields two rows', () => {
  const rows = toManufactureRows([
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Floor', '5L', 3, 0), line('p1', 'Floor', '20L', 2, 0)]),
  ], [])
  expect(rows.map((r) => [r.size_code, r.make])).toEqual([['5L', 3], ['20L', 2]])
})

test('after quick manufacture, stock exactly covers whatever remains', () => {
  // The invariant: with make = outstanding - stock, whatever the whole-order fills
  // absorb, the leftover plus existing stock equals the remaining shortfall.
  const rows = toManufactureRows([
    order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Floor', '5L', 8, 0)]),
    order('o2', 'Woolies', '2026-01-02', [line('p1', 'Floor', '5L', 9, 0)]),
    order('o3', 'Metro', '2026-01-03', [line('p1', 'Floor', '5L', 7, 0)]),
  ], [stock('p1', '5L', 6)])
  const r = rows[0]
  expect(r.make).toBe(18)

  // greedy oldest-first whole-order fills, exactly as record_manufacture does
  let remaining = r.make
  let allocated = 0
  for (const o of r.orders) {
    if (o.short <= remaining) { remaining -= o.short; allocated += o.short }
  }
  expect(allocated).toBe(17)          // Kingsmere Supply Partners 8 + Woolies 9
  const stockAfter = r.in_stock + remaining
  const stillShort = r.outstanding - allocated
  expect(stockAfter).toBe(stillShort) // 7 === 7
})
