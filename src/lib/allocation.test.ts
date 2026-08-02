import { qtyClass } from './allocation'

test('a fully allocated line reads as done', () => {
  expect(qtyClass(3, 3)).toBe('qty-full')
})

test('an over-allocated line still reads as done', () => {
  expect(qtyClass(4, 3)).toBe('qty-full')
})

test('anything outstanding reads as short, including nothing allocated', () => {
  expect(qtyClass(1, 3)).toBe('qty-short')
  expect(qtyClass(0, 3)).toBe('qty-short')
})

test('empty-bottle lines stay neutral', () => {
  expect(qtyClass(15, 15, true)).toBe('qty-empty')
})
