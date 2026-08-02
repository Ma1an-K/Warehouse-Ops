import { toCsv, csvField } from './emCsv'

test('writes a header and one row per record, dates in dd/mm/yyyy', () => {
  const csv = toCsv([
    { made_on: '2026-07-30', product_name: 'Carpet Care', quantity: 24 },
    { made_on: '2026-07-29', product_name: 'Urine', quantity: 12 },
  ])
  expect(csv.split('\r\n')).toEqual([
    'Date,Product,Quantity',
    '30/07/2026,Carpet Care,24',
    '29/07/2026,Urine,12',
  ])
})

test('an empty list still produces the header', () => {
  expect(toCsv([])).toBe('Date,Product,Quantity')
})

test('fields needing escaping are quoted correctly', () => {
  expect(csvField('Carpet Care')).toBe('Carpet Care')
  expect(csvField("Ridgeway Oven 1L")).toBe("Ridgeway Oven 1L")   // an apostrophe is harmless
  expect(csvField('Glass & Mirror')).toBe('Glass & Mirror')
  expect(csvField('Cleaner, Heavy Duty Solvent')).toBe('"Cleaner, Heavy Duty Solvent"')
  expect(csvField('The "Good" Stuff')).toBe('"The ""Good"" Stuff"')
  expect(csvField('Two\nLines')).toBe('"Two\nLines"')
})

test('a product name with a comma does not shift the columns', () => {
  const csv = toCsv([{ made_on: '2026-07-30', product_name: 'Cleaner, Heavy Duty Solvent', quantity: 5 }])
  expect(csv.split('\r\n')[1]).toBe('30/07/2026,"Cleaner, Heavy Duty Solvent",5')
})
