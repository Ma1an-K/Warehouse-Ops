import { summarise, itemFor, melbourneDay, type CheckItem, type StockCheck } from './stockCheck'

const item = (over: Partial<CheckItem>): CheckItem => ({
  product_id: 'p', size_code: '5L', position: 0, result: 'correct', qty_seen: 5, qty_set: null,
  manufactured: 0, checked_by_name: 'Sam', checked_at: '2026-11-09T01:00:00Z', product_name: 'A', ...over,
})
const check = (items: CheckItem[], unchecked: StockCheck['unchecked'] = null): StockCheck => ({
  id: 'c', started_by_name: 'Sam', started_at: '2026-11-09T00:00:00Z',
  finished_by_name: null, finished_at: null, unchecked, items,
})

test('summarise counts each kind once', () => {
  const c = check([
    item({ product_id: 'a' }),
    item({ product_id: 'b', result: 'incorrect', qty_set: 7 }),
    item({ product_id: 'c', result: 'incorrect', manufactured: 4 }),
    item({ product_id: 'd', result: 'incorrect', qty_set: 2, manufactured: 1 }),
  ], [{ name: 'X', size: '5L' }, { name: 'Y', size: '5L' }, { name: 'Z', size: '5L' }])
  expect(summarise(c)).toEqual({ checked: 4, changed: 2, manufactured: 2, correct: 1, unchecked: 3 })
})

test('itemFor finds the answer for a shelf row by product and size', () => {
  const c = check([item({ product_id: 'a', size_code: '5L' }), item({ product_id: 'a', size_code: '10L', qty_seen: 9 })])
  const row = { position: 3, heading: '10L', name: 'A', size: '10L',
    stock: { product_id: 'a', product_name: 'A', size_code: '10L', quantity: 9 } }
  expect(itemFor(c, row)?.qty_seen).toBe(9)
  expect(itemFor(null, row)).toBeUndefined()
})

test('a check is dated by the Melbourne day, not the UTC one', () => {
  // 20:30 UTC on the 8th is 7:30am on Monday the 9th in Melbourne.
  expect(melbourneDay('2026-11-08T20:30:00Z')).toBe('Mon 9 Nov')
  expect(melbourneDay('2026-11-08T20:30:00Z', true)).toBe('Mon 9 Nov 2026')
})
