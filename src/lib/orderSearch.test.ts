import { matchesOrder } from './orderSearch'

const acme = { customer_name: 'Acme Cleaning', invoice_number: 'INV-1042' }
const noInvoice = { customer_name: 'Lantern Bay Motel', invoice_number: null }

test('blank, or whitespace, matches everything', () => {
  expect(matchesOrder(acme, '')).toBe(true)
  expect(matchesOrder(acme, '   ')).toBe(true)
  expect(matchesOrder(noInvoice, '')).toBe(true)
})

test('matches part of the customer name, whatever the case', () => {
  expect(matchesOrder(acme, 'acme')).toBe(true)
  expect(matchesOrder(acme, 'CLEAN')).toBe(true)
  expect(matchesOrder(acme, 'bayside')).toBe(false)
})

test('matches part of the invoice number, with or without the printed #', () => {
  expect(matchesOrder(acme, '1042')).toBe(true)
  expect(matchesOrder(acme, 'inv-10')).toBe(true)
  expect(matchesOrder(acme, '#INV-1042')).toBe(true)
  expect(matchesOrder(acme, '9999')).toBe(false)
})

test('an order with no invoice is still found by name and never by number', () => {
  expect(matchesOrder(noInvoice, 'motel')).toBe(true)
  expect(matchesOrder(noInvoice, '1042')).toBe(false)
})
