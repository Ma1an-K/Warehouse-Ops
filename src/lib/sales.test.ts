vi.mock('./supabase', () => ({ supabase: {} }))

import { addDays } from './payweek'
import {
  addMonths, comparisonRange, MONTH_PRESETS, monthsBefore, monthsEnding, parsePeriod, periodGrain, periodRange, periodWords,
  barShare, bucketsFor, change, customerKey, customerRows, daysIn, firstOrderDates, formatPct, grainFor, headline,
  historyStart, lapsedCustomers, matchingBuckets, melbourneDate, movers, newCustomers, NO_FILTER, ordersIn, OTHER_SIZE, pipeline, previousRange,
  productRows, seriesFor, shareWords, shiftBuckets, sizeRows, spanWords, totals, trendTitle, weeksEnding, wholeShares,
  type Period, type SalesLine, type SalesOrder, type SalesStatus,
} from './sales'

const SIZES = ['750ml', '5L', '20L']

const line = (product: string, size: string | null, qty: number, is_empty = false): SalesLine =>
  ({ product_id: product, product_name: product.toUpperCase(), size_code: size, qty, is_empty })

let seq = 0
const order = (customer: string, placed_on: string, lines: SalesLine[], status: SalesStatus = 'sent'): SalesOrder =>
  ({ id: `o${++seq}`, customer, invoice: null, placed_on, status, lines })

describe('ranges', () => {
  test('a range counts both of its end days', () => {
    expect(daysIn({ from: '2026-11-01', to: '2026-11-01' })).toBe(1)
    expect(daysIn({ from: '2026-08-24', to: '2026-11-22' })).toBe(91)
  })

  test('the previous range is the same length and ends the day before', () => {
    expect(previousRange({ from: '2026-08-24', to: '2026-11-22' })).toEqual({ from: '2026-05-25', to: '2026-08-23' })
    expect(previousRange({ from: '2026-03-01', to: '2026-03-01' })).toEqual({ from: '2026-02-28', to: '2026-02-28' })
  })

  test('a preset is whole weeks ending today', () => {
    const r = weeksEnding('2026-11-23', 13)
    expect(r).toEqual({ from: '2026-08-25', to: '2026-11-23' })
    expect(daysIn(r)).toBe(91)
  })

  test('daylight saving does not bend a range', () => {
    // Melbourne clocks go forward on 4 Oct 2026; calendar days are still days.
    expect(daysIn({ from: '2026-10-01', to: '2026-10-07' })).toBe(7)
  })

  test('history starts at the earliest order, wherever it sits in the list', () => {
    expect(historyStart([order('a', '2026-03-02', []), order('b', '2026-01-13', [])])).toBe('2026-01-13')
    expect(historyStart([])).toBeNull()
  })

  test('a live order is dated by the Melbourne day, not the UTC one', () => {
    // 22:30 UTC on the 22nd is 09:30 on the 23rd in Melbourne (UTC+11 in November)
    expect(melbourneDate('2026-11-22T22:30:00Z')).toBe('2026-11-23')
    expect(melbourneDate('2026-11-22T10:00:00Z')).toBe('2026-11-22')
  })
})

describe('ordersIn', () => {
  const orders = [
    order('A', '2026-10-31', [line('p1', '5L', 4)]),
    order('B', '2026-11-01', [line('p1', '5L', 2), line('p2', '750ml', 3)]),
    order('C', '2026-11-30', [line('p2', '4L', 5)]),
    order('D', '2026-12-01', [line('p1', '5L', 9)]),
  ]
  const nov = { from: '2026-11-01', to: '2026-11-30' }

  test('keeps orders placed on either end day and drops the rest', () => {
    expect(ordersIn(orders, nov, NO_FILTER, SIZES).map((o) => o.customer)).toEqual(['B', 'C'])
  })

  test('a product filter keeps only the matching lines', () => {
    const got = ordersIn(orders, nov, { productId: 'p1', size: null }, SIZES)
    expect(got).toHaveLength(1)
    expect(got[0].lines).toEqual([line('p1', '5L', 2)])
  })

  test('under a filter an order counts only if it holds boxes of what was chosen', () => {
    const mixed = [
      // only empty 750ml bottles: not an order of 750ml, and not an order of p2
      order('Empties', '2026-11-10', [line('p2', '750ml', 40, true), line('p1', '5L', 6)]),
      // boxes and empties of the same thing: counts, and keeps both lines so the empties can still be listed
      order('Both', '2026-11-11', [line('p2', '750ml', 5), line('p2', '750ml', 12, true)]),
    ]
    const bySize = ordersIn(mixed, nov, { productId: null, size: '750ml' }, SIZES)
    expect(bySize.map((o) => o.customer)).toEqual(['Both'])
    expect(bySize[0].lines).toHaveLength(2)
    expect(totals(bySize)).toMatchObject({ orders: 1, boxes: 5, boxesPerOrder: 5, customers: 1 })
    expect(ordersIn(mixed, nov, { productId: 'p2', size: null }, SIZES).map((o) => o.customer)).toEqual(['Both'])
    // with nothing chosen every order counts, whatever is on it
    expect(ordersIn(mixed, nov, NO_FILTER, SIZES).map((o) => o.customer)).toEqual(['Empties', 'Both'])
    expect(ordersIn([order('Bottles', '2026-11-12', [line('p2', '750ml', 9, true)])], nov, NO_FILTER, SIZES)).toHaveLength(1)
  })

  test('a size outside the catalogue is filtered as the other-size group', () => {
    const got = ordersIn(orders, nov, { productId: null, size: OTHER_SIZE }, SIZES)
    expect(got.map((o) => o.customer)).toEqual(['C'])
  })

  test('product and size together must match on the same line', () => {
    expect(ordersIn(orders, nov, { productId: 'p1', size: '750ml' }, SIZES)).toEqual([])
  })
})

describe('totals', () => {
  test('empty bottles are not boxes, but their order is still an order', () => {
    const t = totals([
      order('A', '2026-11-01', [line('p1', '5L', 4), line('p1', '750ml', 12, true)]),
      order('B', '2026-11-02', [line('p1', '750ml', 20, true)]),
    ])
    expect(t).toEqual({ orders: 2, boxes: 4, boxesPerOrder: 2, customers: 2 })
  })

  test('customers are counted ignoring case and outer spaces, nothing more', () => {
    const t = totals([
      order('Acme Pty', '2026-11-01', []), order(' acme pty ', '2026-11-02', []),
      order('ACME PTY', '2026-11-03', []), order('Acme Pty.', '2026-11-04', []),
    ])
    expect(t.customers).toBe(2)
    expect(customerKey('  Ridge\'s Cleaning ')).toBe("ridge's cleaning")
  })

  test('boxes per order is undefined, not zero, when there are no orders', () => {
    expect(totals([])).toEqual({ orders: 0, boxes: 0, boxesPerOrder: null, customers: 0 })
  })
})

describe('change', () => {
  test('gives the difference and the percentage', () => {
    expect(change(120, 100)).toEqual({ diff: 20, pct: 20 })
    expect(change(75, 100)).toEqual({ diff: -25, pct: -25 })
  })
  test('has no percentage against nothing', () => {
    expect(change(5, 0)).toEqual({ diff: 5, pct: null })
  })
  test('formats small movements honestly', () => {
    expect(formatPct(-12.4)).toBe('12%')
    expect(formatPct(0.4)).toBe('<1%')
    expect(formatPct(0)).toBe('0%')
  })
})

describe('shares of a whole', () => {
  // The 3-month product card on 24 Nov 2026: rounded one by one these read 17, 15, 10, 10, 9, 7, 6, 5, 23 = 102.
  const PRODUCTS = [1351, 1178, 768, 768, 700, 577, 452, 386, 1854]
  test('whole percentages of parts that cover the whole add up to exactly 100', () => {
    const shares = wholeShares(PRODUCTS, 8034)
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100)
    expect(shares).toEqual([17, 15, 9, 9, 9, 7, 6, 5, 23])
    expect(wholeShares([19, 11], 30)).toEqual([63, 37])
  })
  test('equal parts print the same figure, even when that leaves the list a point short', () => {
    expect(wholeShares([1, 1, 1], 3)).toEqual([33, 33, 33])
    // 30, seven tens and 20 of 120: three points are owed, one to the 20 and two that seven equal rows cannot share
    expect(wholeShares([30, 10, 10, 10, 10, 10, 10, 10, 20], 120)).toEqual([25, 8, 8, 8, 8, 8, 8, 8, 17])
  })
  test('a larger part never prints a smaller figure than a smaller part', () => {
    const values = [1351, 1178, 768, 768, 700, 577, 452, 386, 1854]
    const shares = wholeShares(values, 8034)
    for (let i = 0; i < values.length; i++) for (let j = 0; j < values.length; j++) if (values[i] > values[j]) expect(shares[i]).toBeGreaterThanOrEqual(shares[j])
    expect(shares.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(100)
  })
  test('no printed share is a full point from the truth', () => {
    wholeShares(PRODUCTS, 8034).forEach((share, i) => expect(Math.abs(share - (PRODUCTS[i] / 8034) * 100)).toBeLessThan(1))
  })
  test('parts that do not cover the whole add up to what they really come to', () => {
    // 67 of 8,034 is 0.8%: with the other sizes left out the list must not be padded up to 100
    expect(wholeShares([5533, 1047], 8034)).toEqual([69, 13])
    expect(wholeShares([0, 0], 0)).toEqual([0, 0])
  })
  test('a part that is real but rounds to nothing is "<1%", never "0%"', () => {
    const shares = wholeShares([67, 1047, 615, 5533, 212, 560], 8034)
    expect(shares).toEqual([1, 13, 8, 69, 2, 7])
    expect(shareWords(0, 3)).toBe('<1%')
    expect(shareWords(0, 0)).toBe('0%')
    expect(shareWords(19, 4660)).toBe('19%')
  })
  test('a bar covers its exact share of the track: 19% of the boxes is 19% of the track, whatever the biggest row is', () => {
    expect(barShare(4660, 24702)).toBeCloseTo(18.865, 3)
    expect(barShare(5533, 8034)).toBeCloseTo(68.870, 3)
    expect(barShare(8034, 8034)).toBe(100)
    expect(barShare(0, 8034)).toBe(0)
    expect(barShare(5, 0)).toBe(0)
  })
})

describe('new customers', () => {
  const all = [
    order('Old', '2026-02-01', []), order('Old', '2026-11-05', []),
    order('Fresh', '2026-11-06', []), order('FRESH ', '2026-11-20', []),
    order('Later', '2026-12-01', []),
  ]
  const nov = { from: '2026-11-01', to: '2026-11-30' }

  test('a customer is new when their first order ever is inside the range', () => {
    const first = firstOrderDates(all)
    expect(first.get('fresh')).toBe('2026-11-06')
    expect(newCustomers(ordersIn(all, nov, NO_FILTER, SIZES), nov, first)).toBe(1)
  })
})

describe('buckets', () => {
  test('grain follows the length of the range', () => {
    expect(grainFor(weeksEnding('2026-11-23', 4))).toBe('day')
    expect(grainFor(weeksEnding('2026-11-23', 13))).toBe('week')
    expect(grainFor(weeksEnding('2026-11-23', 26))).toBe('week')
    expect(grainFor({ from: '2026-01-13', to: '2026-11-23' })).toBe('month')
  })

  test('a short range gets one bucket a day', () => {
    const { buckets } = bucketsFor({ from: '2026-11-21', to: '2026-11-23' })
    expect(buckets.map((b) => b.from)).toEqual(['2026-11-21', '2026-11-22', '2026-11-23'])
    expect(buckets[2].label).toBe('Mon 23 Nov')
  })

  test('a preset splits into whole 7-day blocks, the newest ending on the last day', () => {
    const { grain, buckets } = bucketsFor(weeksEnding('2026-11-23', 13))
    expect(grain).toBe('week')
    expect(buckets).toHaveLength(13)
    expect(buckets[0]).toMatchObject({ from: '2026-08-25', to: '2026-08-31', partial: false })
    expect(buckets[12]).toMatchObject({ from: '2026-11-17', to: '2026-11-23', label: '17 Nov – 23 Nov', partial: false })
  })

  test('a range that is not whole weeks leaves one short block at the old end', () => {
    const { buckets } = bucketsFor({ from: '2026-09-01', to: '2026-10-10' }) // 40 days
    expect(buckets).toHaveLength(6)
    expect(buckets[0]).toMatchObject({ from: '2026-09-01', to: '2026-09-05', partial: true })
    expect(buckets.slice(1).every((b) => !b.partial)).toBe(true)
  })

  test('a long range goes by calendar month and flags the part months', () => {
    const { grain, buckets } = bucketsFor({ from: '2026-01-13', to: '2026-11-23' })
    expect(grain).toBe('month')
    expect(buckets).toHaveLength(11)
    expect(buckets[0]).toMatchObject({ from: '2026-01-13', to: '2026-01-31', label: 'January 2026', partial: true })
    expect(buckets[1]).toMatchObject({ from: '2026-02-01', to: '2026-02-28', partial: false })
    expect(buckets[10]).toMatchObject({ from: '2026-11-01', to: '2026-11-23', tick: 'Nov', partial: true })
  })

  test('every day of the range falls in exactly one bucket', () => {
    for (const range of [weeksEnding('2026-11-23', 4), { from: '2026-09-01', to: '2026-10-10' }, { from: '2026-01-13', to: '2026-11-23' }]) {
      const { buckets } = bucketsFor(range)
      expect(buckets.reduce((n, b) => n + daysIn(b), 0)).toBe(daysIn(range))
      expect(buckets[0].from).toBe(range.from)
      expect(buckets[buckets.length - 1].to).toBe(range.to)
    }
  })

  test('orders and boxes land in the bucket of the day they were placed', () => {
    const { buckets } = bucketsFor({ from: '2026-10-01', to: '2026-11-23' })
    const points = seriesFor([
      order('A', '2026-11-16', [line('p1', '5L', 3)]),                           // last day of the block before
      order('B', '2026-11-17', [line('p1', '5L', 5), line('p1', '750ml', 9, true)]),
      order('C', '2026-11-23', [line('p2', '20L', 1)]),
      order('D', '2026-12-25', [line('p2', '20L', 100)]),                        // outside every bucket
    ], buckets)
    expect(points[points.length - 1]).toEqual({ orders: 2, boxes: 6 })
    expect(points[points.length - 2]).toEqual({ orders: 1, boxes: 3 })
    expect(points.reduce((n, p) => n + p.orders, 0)).toBe(3)
  })

  test('shifted buckets cover the previous period slot for slot', () => {
    const range = weeksEnding('2026-11-23', 13)
    const shifted = shiftBuckets(bucketsFor(range).buckets, daysIn(range))
    const prev = previousRange(range)
    expect(shifted[0].from).toBe(prev.from)
    expect(shifted[12].to).toBe(prev.to)
  })
})

describe('the matching slot of the period before', () => {
  const days = (r: { from: string; to: string }) => bucketsFor(r, 'day').buckets
  const weeks = (r: { from: string; to: string }) => bucketsFor(r, 'week').buckets

  test('a 31-day month against the 30-day month before: the newest days line up and the oldest has no match', () => {
    // 25 Oct – 24 Nov against 25 Sept – 24 Oct
    const now = days({ from: '2026-10-25', to: '2026-11-24' }), before = days({ from: '2026-09-25', to: '2026-10-24' })
    const match = matchingBuckets(now, before)
    expect(match).toHaveLength(31)
    expect(match[30]).toMatchObject({ from: '2026-10-24' })
    expect(match[1]).toMatchObject({ from: '2026-09-25' })
    // 24 Sept is outside the month before: no figure, rather than a nought for a day that was never counted
    expect(match[0]).toBeNull()
  })

  test('every matched slot lies inside the period before, so the ticks add up to its total', () => {
    const before = { from: '2026-09-25', to: '2026-10-24' }
    const orders = [order('A', '2026-09-24', [line('p1', '5L', 9)]), order('A', '2026-09-25', [line('p1', '5L', 2)]), order('A', '2026-10-24', [line('p1', '5L', 5)])]
    const previous = ordersIn(orders, before, NO_FILTER, SIZES)
    const match = matchingBuckets(days({ from: '2026-10-25', to: '2026-11-24' }), days(before))
    const ticks = match.map((b) => (b ? seriesFor(previous, [b])[0] : null))
    expect(ticks[0]).toBeNull()
    expect(ticks[1]).toEqual({ orders: 1, boxes: 2 })
    expect(ticks[30]).toEqual({ orders: 1, boxes: 5 })
    expect(ticks.reduce((n, p) => n + (p?.boxes ?? 0), 0)).toBe(totals(previous).boxes)
  })

  test('two periods of the same length match slot for slot, part blocks included', () => {
    const now = weeks({ from: '2026-08-25', to: '2026-11-24' }), before = weeks({ from: '2026-05-25', to: '2026-08-24' })
    const match = matchingBuckets(now, before)
    expect(match.every((b) => b !== null)).toBe(true)
    expect(match[13]).toMatchObject({ from: '2026-08-18', to: '2026-08-24' })
    expect(match[0]).toMatchObject({ from: '2026-05-25', to: '2026-05-25', partial: true })
  })

  test('a 7-day block is never matched with a shorter one', () => {
    // 1 Dec – 28 Feb is 90 days, the three months before it 92: the old ends are part blocks of 6 and 1 days
    const now = weeks({ from: '2026-12-01', to: '2027-02-28' }), before = weeks({ from: '2026-09-01', to: '2026-11-30' })
    const match = matchingBuckets(now, before)
    expect(match[match.length - 1]).toMatchObject({ from: '2026-11-24', to: '2026-11-30' })
    expect(match[0]).toBeNull()
    expect(match.slice(1).every((b) => b !== null)).toBe(true)
  })
})

describe('breakdowns', () => {
  const current = [
    order('A', '2026-11-01', [line('p1', '5L', 10), line('p2', '750ml', 4), line('p2', '750ml', 30, true)]),
    order('B', '2026-11-02', [line('p1', '20L', 2), line('p3', '4L', 1)]),
  ]
  const previous = [
    order('A', '2026-10-01', [line('p1', '5L', 5), line('p4', '5L', 8)]),
    order('C', '2026-10-02', [line('p2', '750ml', 9)]),
  ]

  test('products are ranked by boxes now and carry the previous figure', () => {
    const rows = productRows(current, previous)
    expect(rows.map((r) => [r.name, r.boxes, r.prev])).toEqual([
      ['P1', 12, 5], ['P2', 4, 9], ['P3', 1, 0], ['P4', 0, 8],
    ])
    expect(rows.reduce((n, r) => n + r.boxes, 0)).toBe(totals(current).boxes)
  })

  test('movers are the biggest rises and falls, a product that vanished included', () => {
    const { rises, falls } = movers(productRows(current, previous), 2)
    expect(rises.map((r) => r.name)).toEqual(['P1', 'P3'])
    expect(falls.map((r) => r.name)).toEqual(['P4', 'P2'])
  })

  test('sizes stay in catalogue order, with an other group only when it is needed', () => {
    expect(sizeRows(current, previous, SIZES)).toEqual([
      { size: '750ml', boxes: 4, prev: 9 },
      { size: '5L', boxes: 10, prev: 13 },
      { size: '20L', boxes: 2, prev: 0 },
      { size: OTHER_SIZE, boxes: 1, prev: 0 },
    ])
    expect(sizeRows(previous, [], SIZES).map((r) => r.size)).toEqual(SIZES)
  })

  test('customer rows merge spellings, show the commonest one and compare with before', () => {
    const range = { from: '2026-11-01', to: '2026-11-30' }
    const cur = [
      order('acme', '2026-11-03', [line('p1', '5L', 1)]),
      order('Acme', '2026-11-09', [line('p1', '5L', 2)]),
      order('Acme ', '2026-11-05', [line('p1', '5L', 3)]),
      order('Zed', '2026-11-04', [line('p1', '5L', 20)]),
    ]
    const prev = [order('ACME', '2026-10-10', [line('p1', '5L', 7)]), order('Gone', '2026-10-11', [line('p1', '5L', 50)])]
    const rows = customerRows(cur, prev, range, firstOrderDates([...cur, ...prev]))
    expect(rows).toEqual([
      { key: 'zed', name: 'Zed', orders: 1, boxes: 20, prevOrders: 0, prevBoxes: 0, lastOrder: '2026-11-04', isNew: true },
      { key: 'acme', name: 'Acme', orders: 3, boxes: 6, prevOrders: 1, prevBoxes: 7, lastOrder: '2026-11-09', isNew: false },
    ])
  })

  test('the pipeline counts only orders that have not been sent', () => {
    const rows = pipeline([
      order('A', '2026-11-20', [line('p1', '5L', 4)], 'wrapped'),
      order('B', '2026-11-21', [line('p1', '5L', 6), line('p1', '750ml', 9, true)], 'wrapped'),
      order('C', '2026-11-22', [line('p1', '5L', 1)], 'booked'),
      order('D', '2026-11-01', [line('p1', '5L', 99)], 'sent'),
    ])
    expect(rows).toEqual([
      { status: 'in_progress', orders: 0, boxes: 0 },
      { status: 'wrapped', orders: 2, boxes: 10 },
      { status: 'booked', orders: 1, boxes: 1 },
    ])
  })
})

describe('headline', () => {
  const t = (orders: number, boxes: number) => ({ orders, boxes, boxesPerOrder: orders ? boxes / orders : null, customers: 0 })

  test('says which way orders moved and by how much', () => {
    expect(headline(t(112, 2240), t(100, 2000), '3 months')).toBe('Orders are up 12% on the 3 months before, and boxes are up 12%.')
  })
  test('calls out boxes when they tell a different story', () => {
    expect(headline(t(90, 2200), t(100, 2000), 'month')).toBe('Orders are down 10% on the month before, but boxes are up 10%.')
    expect(headline(t(100, 1500), t(100, 2000), '10 days')).toBe('Orders are level with the 10 days before, but boxes are down 25%.')
  })
  test('makes no comparison when there is nothing to compare with', () => {
    expect(headline(t(1100, 25000), null, '12 months')).toBe('1,100 orders and 25,000 boxes in this range.')
    expect(headline(t(0, 0), t(4, 9), 'month')).toBe('No orders were placed in this range.')
  })
  test('names the span in the largest whole unit', () => {
    expect(spanWords(7)).toBe('week')
    expect(spanWords(182)).toBe('26 weeks')
    expect(spanWords(30)).toBe('30 days')
  })
})

describe('trend title', () => {
  const weeks = bucketsFor(weeksEnding('2026-11-23', 4 * 2)).buckets // 8 blocks
  const pts = (orders: number[]) => orders.map((o) => ({ orders: o, boxes: o * 10 }))

  test('weekly: the newest block against the average of the ones before it', () => {
    expect(trendTitle(pts([20, 20, 30, 30, 20, 20, 30, 20]), weeks, 'week', 'orders'))
      .toBe('20 orders in the latest 7 days, 18% below the average of 24 per 7 days before that')
    expect(trendTitle(pts([20, 20, 20, 20, 20, 20, 20, 30]), weeks, 'week', 'boxes'))
      .toBe('300 boxes in the latest 7 days, 50% above the average of 200 per 7 days before that')
  })

  test('daily and monthly: the busiest bucket', () => {
    const days = bucketsFor({ from: '2026-11-21', to: '2026-11-23' }).buckets
    expect(trendTitle(pts([1, 7, 2]), days, 'day', 'orders')).toBe('Sun 22 Nov was the busiest day, with 7 orders')
  })

  test('says so when there is nothing', () => {
    expect(trendTitle(pts([0, 0, 0, 0, 0, 0, 0, 0]), weeks, 'week', 'boxes')).toBe('No boxes in this range')
  })
})

test('lapsed customers ordered before and not now, biggest first', () => {
  const o = (c: string, d: string, qty: number): SalesOrder => order(c, d, [line('p1', '5L', qty)])
  const rows = lapsedCustomers(
    [o('Stays', '2026-11-02', 1)],
    [o('stays ', '2026-10-02', 5), o('Small', '2026-10-03', 2), o('Big', '2026-10-04', 40), o('BIG', '2026-10-09', 1)],
  )
  expect(rows).toEqual([
    { key: 'big', name: 'Big', prevOrders: 2, prevBoxes: 41 },
    { key: 'small', name: 'Small', prevOrders: 1, prevBoxes: 2 },
  ])
})

describe('month periods', () => {
  const q = (s: string) => new URLSearchParams(s)

  test('adding months keeps the day, and falls back to the month end when there is no such day', () => {
    expect(addMonths('2026-11-23', -3)).toBe('2026-08-23')
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28')
    expect(addMonths('2028-03-31', -1)).toBe('2028-02-29')
    expect(addMonths('2028-02-29', -12)).toBe('2027-02-28')
    expect(addMonths('2026-02-10', -3)).toBe('2025-11-10')
    expect(addMonths('2026-01-31', -2)).toBe('2025-11-30')
    expect(addMonths('2026-10-31', 1)).toBe('2026-11-30')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
  })

  test('a preset of N months ends today and starts N months back plus a day', () => {
    expect(monthsEnding('2026-11-23', 3)).toEqual({ from: '2026-08-24', to: '2026-11-23' })
    expect(monthsEnding('2026-11-23', 1)).toEqual({ from: '2026-10-24', to: '2026-11-23' })
    expect(monthsEnding('2026-11-23', 12)).toEqual({ from: '2025-11-24', to: '2026-11-23' })
    expect(monthsEnding('2026-03-31', 1)).toEqual({ from: '2026-03-01', to: '2026-03-31' })
    expect(monthsEnding('2028-02-29', 12)).toEqual({ from: '2027-03-01', to: '2028-02-29' })
    expect(monthsEnding('2026-01-15', 3)).toEqual({ from: '2025-10-16', to: '2026-01-15' })
  })

  test('the comparison is the N months immediately before, with no gap and no overlap', () => {
    expect(monthsBefore('2026-11-23', 3)).toEqual({ from: '2026-05-24', to: '2026-08-23' })
    expect(monthsBefore('2026-11-23', 1)).toEqual({ from: '2026-09-24', to: '2026-10-23' })
    expect(monthsBefore('2026-03-31', 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthsBefore('2026-01-15', 3)).toEqual({ from: '2025-07-16', to: '2025-10-15' })
    for (const today of ['2026-11-23', '2026-03-31', '2028-02-29', '2026-05-30', '2026-01-01']) {
      for (const n of MONTH_PRESETS) {
        expect(addDays(monthsBefore(today, n).to, 1)).toBe(monthsEnding(today, n).from)
      }
    }
  })

  test('a period knows its range, its comparison, its words and its grain', () => {
    const three: Period = { kind: 'months', months: 3 }
    expect(periodRange(three, '2026-11-23')).toEqual({ from: '2026-08-24', to: '2026-11-23' })
    expect(comparisonRange(three, '2026-11-23')).toEqual({ from: '2026-05-24', to: '2026-08-23' })
    expect(periodWords(three)).toBe('3 months')
    expect(periodWords({ kind: 'months', months: 1 })).toBe('month')
    expect(MONTH_PRESETS.map((months) => periodGrain({ kind: 'months', months }))).toEqual(['day', 'week', 'month', 'month', 'month'])

    const custom: Period = { kind: 'custom', range: { from: '2026-09-12', to: '2026-11-03' } }
    expect(periodRange(custom, '2026-11-23')).toEqual(custom.range)
    // 53 days, so the 53 days before
    expect(comparisonRange(custom, '2026-11-23')).toEqual({ from: '2026-07-21', to: '2026-09-11' })
    expect(periodWords(custom)).toBe('53 days')
    expect(periodGrain(custom)).toBe('week')
  })

  test('the address names a preset or a custom range, and anything else is three months', () => {
    expect(parsePeriod(q(''))).toEqual({ kind: 'months', months: 3 })
    expect(parsePeriod(q('period=6m'))).toEqual({ kind: 'months', months: 6 })
    expect(parsePeriod(q('period=12m'))).toEqual({ kind: 'months', months: 12 })
    expect(parsePeriod(q('period=2m'))).toEqual({ kind: 'months', months: 3 })
    expect(parsePeriod(q('period=all'))).toEqual({ kind: 'months', months: 3 })
    expect(parsePeriod(q('from=2026-09-12&to=2026-11-03'))).toEqual({ kind: 'custom', range: { from: '2026-09-12', to: '2026-11-03' } })
    // backwards, half given, or not a day: ignored
    expect(parsePeriod(q('from=2026-11-03&to=2026-09-12&period=1m'))).toEqual({ kind: 'months', months: 1 })
    expect(parsePeriod(q('from=2026-09-12'))).toEqual({ kind: 'months', months: 3 })
    expect(parsePeriod(q('from=2026-02-30&to=2026-03-01'))).toEqual({ kind: 'months', months: 3 })
    expect(parsePeriod(q('from=yesterday&to=today'))).toEqual({ kind: 'months', months: 3 })
  })

  test('three months in 7-day blocks leaves one short block at the start, marked as part', () => {
    const { grain, buckets } = bucketsFor({ from: '2026-08-24', to: '2026-11-23' }, 'week')
    expect(grain).toBe('week')
    expect(buckets).toHaveLength(14)
    expect(buckets[0]).toMatchObject({ from: '2026-08-24', to: '2026-08-24', partial: true, label: '24 Aug' })
    expect(buckets[13]).toMatchObject({ from: '2026-11-17', to: '2026-11-23', partial: false })
  })

  test('a grain can be asked for whatever the length', () => {
    expect(bucketsFor({ from: '2026-05-24', to: '2026-11-23' }, 'month').buckets.map((b) => [b.tick, b.partial])).toEqual([
      ['May', true], ['Jun', false], ['Jul', false], ['Aug', false], [expect.stringMatching(/^Sep/), false], ['Oct', false], ['Nov', true],
    ])
    expect(bucketsFor({ from: '2026-10-24', to: '2026-11-23' }, 'day').buckets).toHaveLength(31)
  })
})
