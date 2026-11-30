import { describe, expect, it } from 'vitest'
import { nameOf, pickNames, type NamedOrder } from './consignmentAnswers'

const order = (id: string, customer_name: string, over: Partial<NamedOrder> = {}): NamedOrder => ({
  id, customer_name, invoice_number: null, status: 'wrapped', weight_kg: 152, ...over,
})

describe('pickNames', () => {
  it('keeps each name short when no other option shares it', () => {
    const orders = [order('a', 'Tanner Group'), order('b', 'Lantern Bay Motel', { invoice_number: '7731' })]
    expect(pickNames(['a', 'b'], orders)).toEqual(new Map([['a', 'Tanner Group'], ['b', 'Lantern Bay Motel #7731']]))
    // The same as nameOf, which names an order anywhere else.
    expect(pickNames(['a'], orders).get('a')).toBe(nameOf('a', orders))
  })

  it('adds the status and goods weight, as the order card shows them, to a name two options share', () => {
    const orders = [
      order('a', 'Tanner Group'),
      order('b', 'Tanner Group', { status: 'booked', weight_kg: 96.5 }),
      order('c', 'Lantern Bay Motel'),
    ]
    expect(pickNames(['a', 'b', 'c'], orders)).toEqual(new Map([
      ['a', 'Tanner Group · Wrapped · 152 kg'],
      ['b', 'Tanner Group · Booked · 96.5 kg'],
      ['c', 'Lantern Bay Motel'],
    ]))
  })

  it('compares only the options given, not every order loaded', () => {
    const orders = [order('a', 'Tanner Group'), order('b', 'Tanner Group')]
    expect(pickNames(['a'], orders)).toEqual(new Map([['a', 'Tanner Group']]))
  })

  it('an invoice number already tells two orders apart', () => {
    const orders = [order('a', 'Tanner Group', { invoice_number: '9520' }), order('b', 'Tanner Group', { invoice_number: '9522' })]
    expect(pickNames(['a', 'b'], orders)).toEqual(new Map([['a', 'Tanner Group #9520'], ['b', 'Tanner Group #9522']]))
  })

  it('an order the page has not loaded keeps its short id, and an option listed twice is still one option', () => {
    const unloaded = 'e2b0c1d4-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
    const orders = [order('a', 'Tanner Group')]
    expect(pickNames([unloaded, 'a', 'a'], orders)).toEqual(new Map([[unloaded, 'Order e2b0c1d4'], ['a', 'Tanner Group']]))
  })
})
