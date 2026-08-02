import { buildMadeBlob } from './madeWorkbook'
import { buildMadeGrid } from './manufacturedGrid'

// The page tests mock this module, so without these the writer itself is never run —
// and every cell carries a border object, including the blank ones.
test('builds a real xlsx blob for a day with and without records', async () => {
  const products = [{ id: 'p1', name: 'Citrus Degreaser' }, { id: 'p2', name: 'Neutral Floor Wash' }]

  const withData = await buildMadeBlob(
    buildMadeGrid(products, [{ product_id: 'p2', size_code: '5L', quantity: 8 }]),
    '2026-07-30',
  )
  expect(withData.size).toBeGreaterThan(0)
  expect(withData.type).toContain('spreadsheet')

  // an entirely blank day is the common case and every cell is then a styled empty
  const empty = await buildMadeBlob(buildMadeGrid(products, []), '2026-07-29')
  expect(empty.size).toBeGreaterThan(0)
})
