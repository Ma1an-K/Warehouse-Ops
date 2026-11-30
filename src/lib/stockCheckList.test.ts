import { SHELF_LIST, resolveShelfList } from './stockCheckList'
import type { StockRow } from './stock'

const flat = SHELF_LIST.flatMap((s) => s.rows)
const allStock = (): StockRow[] => {
  const seen = new Set<string>()
  return flat.filter((r) => !seen.has(r.name + r.size) && seen.add(r.name + r.size))
    .map((r, i) => ({ product_id: `p${i}`, product_name: r.name, size_code: r.size, quantity: 5 }))
}

test('the list is the 62 rows Alex gave, in his order', () => {
  expect(flat).toHaveLength(62)
  expect(SHELF_LIST.map((s) => s.heading)).toEqual(['5L', '750ml', '1L', '10L', '20L', 'Redgum'])
  expect(SHELF_LIST.map((s) => s.rows.length)).toEqual([15, 9, 6, 15, 15, 2])
  expect(SHELF_LIST[0].rows.map((r) => r.name)).toEqual([
    'Neutral Floor Wash', 'Carpet Extraction', 'Odour Neutraliser', 'Toilet Bowl Gel', 'Urinal Blocks Fluid',
    'Citrus Degreaser', 'Grease Trap Wash', 'Drain Digester', 'Oven & Grill', 'Multi-Purpose Base', 'Heavy Duty Solvent',
    'Glass & Mirror', 'Hard Surface Primer', 'Washroom Descaler', 'Bin & Chute Wash'])
  expect(SHELF_LIST[1].rows.map((r) => r.name)).toEqual([
    'Washroom Descaler', 'Toilet Bowl Gel', 'Multi-Purpose Base', 'Glass & Mirror', 'Hard Surface Primer',
    'Urinal Blocks Fluid', 'Odour Neutraliser', 'Carpet Extraction', 'Citrus Degreaser'])
  expect(SHELF_LIST[2].rows).toEqual([
    { name: 'Neutral Floor Wash', size: '1L' }, { name: 'Carpet Extraction', size: '1L' },
    { name: 'Heavy Duty Solvent', size: '1L' }, { name: 'Drain Digester', size: '1L' },
    { name: 'Grease Trap Wash', size: '1L' }, { name: 'Oven & Grill', size: '500ml' }])
  expect(SHELF_LIST[3].rows.map((r) => r.name)).toEqual(SHELF_LIST[0].rows.map((r) => r.name))
  expect(SHELF_LIST[3].rows.every((r) => r.size === '10L')).toBe(true)
  expect(SHELF_LIST[4].rows.every((r) => r.size === '20L')).toBe(true)
  expect(SHELF_LIST[5].rows).toEqual([{ name: 'Redgum Floor', size: '5L' }, { name: 'Hard Surface Redgum', size: '5L' }])
})

test('nothing Alex left off is on it', () => {
  for (const name of ['Descaler', 'Sanitiser Concentrate', 'Stainless Polish']) {
    expect(flat.some((r) => r.name === name)).toBe(false)
  }
  expect(flat.some((r) => r.name === 'Bin & Chute Wash' && r.size === '750ml')).toBe(false)
  expect(flat.some((r) => r.name === 'Oven & Grill' && r.size === '1L')).toBe(false)
  expect(new Set(flat.map((r) => r.name + '|' + r.size)).size).toBe(62)
})

test('a listed product missing from stock is reported, not dropped', () => {
  const stock = allStock().filter((r) => !(r.product_name === 'Bin & Chute Wash' && r.size_code === '5L'))
  const got = resolveShelfList(stock)
  expect(got.missing).toEqual([{ name: 'Bin & Chute Wash', size: '5L' }])
  expect(got.total).toBe(61)
  expect(got.sections[0].rows).toHaveLength(14)
  expect(got.sections[5].rows[0]).toMatchObject({ name: 'Redgum Floor', position: 60 })
})

test('stock that is not on the list is ignored', () => {
  const stock = [...allStock(), { product_id: 'x', product_name: 'Descaler', size_code: '5L', quantity: 1 }]
  const got = resolveShelfList(stock)
  expect(got.total).toBe(62)
  expect(got.sections.flatMap((s) => s.rows).some((r) => r.name === 'Descaler')).toBe(false)
  expect(got.sections[0].rows[0]).toMatchObject({ position: 0, heading: '5L', stock: { quantity: 5 } })
})
