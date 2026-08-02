import { buildMadeGrid, MADE_SIZES } from './manufacturedGrid'

const PRODUCTS = [
  { id: 'p1', name: 'Citrus Degreaser' },
  { id: 'p2', name: 'Heavy Duty Solvent Solvent' },
  { id: 'p3', name: 'Neutral Floor Wash' },
]
const col = (size: string) => MADE_SIZES.indexOf(size)

test('every product gets a row even when nothing was made', () => {
  const grid = buildMadeGrid(PRODUCTS, [])
  expect(grid.rows.map((r) => r.product_name)).toEqual(['Citrus Degreaser', 'Heavy Duty Solvent Solvent', 'Neutral Floor Wash'])
  expect(grid.rows.every((r) => r.cells.every((c) => c === null))).toBe(true)
  expect(grid.total).toBe(0)
})

test('a record lands in the right product row and size column', () => {
  const grid = buildMadeGrid(PRODUCTS, [{ product_id: 'p3', size_code: '5L', quantity: 8 }])
  const row = grid.rows.find((r) => r.product_id === 'p3')!
  expect(row.cells[col('5L')]).toBe(8)
  // and nowhere else
  expect(row.cells.filter((c) => c !== null)).toEqual([8])
  expect(grid.rows.find((r) => r.product_id === 'p1')!.cells.every((c) => c === null)).toBe(true)
})

test('several runs of the same product and size sum into one cell', () => {
  const grid = buildMadeGrid(PRODUCTS, [
    { product_id: 'p2', size_code: '10L', quantity: 3 },
    { product_id: 'p2', size_code: '10L', quantity: 3 },
    { product_id: 'p2', size_code: '5L', quantity: 3 },
  ])
  const row = grid.rows.find((r) => r.product_id === 'p2')!
  expect(row.cells[col('10L')]).toBe(6)
  expect(row.cells[col('5L')]).toBe(3)
  expect(grid.total).toBe(9)
})

test('cells with nothing made stay null rather than zero', () => {
  const grid = buildMadeGrid(PRODUCTS, [{ product_id: 'p1', size_code: '750ml', quantity: 2 }])
  const row = grid.rows.find((r) => r.product_id === 'p1')!
  expect(row.cells[col('500ml')]).toBeNull()
  expect(row.cells[col('750ml')]).toBe(2)
})

test('the day total sums every cell', () => {
  const grid = buildMadeGrid(PRODUCTS, [
    { product_id: 'p1', size_code: '1L', quantity: 4 },
    { product_id: 'p2', size_code: '20L', quantity: 1 },
    { product_id: 'p3', size_code: '5L', quantity: 8 },
  ])
  expect(grid.total).toBe(13)
})

test('a record for a product not in the list is ignored', () => {
  const grid = buildMadeGrid(PRODUCTS, [
    { product_id: 'gone', size_code: '5L', quantity: 99 },
    { product_id: 'p1', size_code: '5L', quantity: 2 },
  ])
  expect(grid.total).toBe(2)
  expect(grid.rows).toHaveLength(3)
})

test('an unrecognised size code is ignored', () => {
  const grid = buildMadeGrid(PRODUCTS, [{ product_id: 'p1', size_code: '4L', quantity: 7 }])
  expect(grid.total).toBe(0)
  expect(grid.rows.every((r) => r.cells.every((c) => c === null))).toBe(true)
})

test('the columns are the six catalogue sizes in order', () => {
  expect(buildMadeGrid([], []).sizes).toEqual(['500ml', '750ml', '1L', '5L', '10L', '20L'])
})
