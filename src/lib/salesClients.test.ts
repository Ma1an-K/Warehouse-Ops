vi.mock('./supabase', () => ({ supabase: {} }))

import { bucketsFor, type SalesLine, type SalesOrder, type SalesStatus } from './sales'
import {
  activeClients, biggestChanges, changesTitle, clientDetail, clientHeadline, clientNames, clientRhythms, clientTotals,
  concentration, concentrationTitle, dueForReorder, formatShare, dueTitle, heatBreaks, heatClass, heatKey, median, mixProducts, shareClass, timelineDays,
  mixRows, mixTitle, orderPattern, orderRows, patternTitle, rhythmRows, rhythmTitle, scopeWords, SHARE_BREAKS,
  sizeMixWords, type ClientTotal,
} from './salesClients'

const SIZES = ['750ml', '5L', '20L']

const line = (product: string, size: string | null, qty: number, is_empty = false): SalesLine =>
  ({ product_id: product, product_name: product.toUpperCase(), size_code: size, qty, is_empty })

let seq = 0
const order = (customer: string, placed_on: string, lines: SalesLine[], status: SalesStatus = 'sent', invoice: string | null = null): SalesOrder =>
  ({ id: `o${String(++seq).padStart(4, '0')}`, customer, invoice, placed_on, status, lines })

/** A client row without going through orders, for the rules that only read totals. */
const client = (name: string, boxes: number, prevBoxes: number, orders = boxes > 0 ? 1 : 0, prevOrders = prevBoxes > 0 ? 1 : 0): ClientTotal =>
  ({ key: name.toLowerCase(), name, orders, boxes, prevOrders, prevBoxes })

describe('median', () => {
  test('the middle value, or halfway between the middle two', () => {
    expect(median([9, 1, 5])).toBe(5)
    expect(median([1, 2, 10, 20])).toBe(6)
    expect(median([])).toBeNull()
  })
})

describe('clientNames', () => {
  test('one name per client: the spelling used most, across case and padding', () => {
    const names = clientNames([order('ACME', '2026-01-01', []), order('Acme ', '2026-01-02', []), order('Acme', '2026-01-03', []), order('Bright', '2026-01-03', [])])
    expect(names.get('acme')).toBe('Acme')
    expect(names.get('bright')).toBe('Bright')
    expect(names.size).toBe(2)
  })

  test('a tie goes to the spelling that sorts first', () => {
    expect(clientNames([order('acme', '2026-01-01', []), order('ACME', '2026-01-02', [])]).get('acme')).toBe('ACME')
  })
})

describe('clientTotals', () => {
  const current = [order('Acme', '2026-11-01', [line('p1', '5L', 10), line('p1', '750ml', 30, true)]), order('acme', '2026-11-08', [line('p1', '5L', 5)]), order('Bright', '2026-11-02', [line('p2', '5L', 20)])]
  const previous = [order('Acme', '2026-10-01', [line('p1', '5L', 4)]), order('Gone', '2026-10-02', [line('p1', '5L', 9)])]
  const rows = clientTotals(current, previous, clientNames([...current, ...previous]))

  test('covers clients of either period, largest now first, and never counts empties', () => {
    expect(rows).toEqual([
      { key: 'bright', name: 'Bright', orders: 1, boxes: 20, prevOrders: 0, prevBoxes: 0 },
      { key: 'acme', name: 'Acme', orders: 2, boxes: 15, prevOrders: 1, prevBoxes: 4 },
      { key: 'gone', name: 'Gone', orders: 0, boxes: 0, prevOrders: 1, prevBoxes: 9 },
    ])
  })

  test('active clients are the ones with an order now', () => {
    expect(activeClients(rows).map((r) => r.name)).toEqual(['Bright', 'Acme'])
  })
})

describe('scopeWords', () => {
  test('names whichever of product and size is set', () => {
    expect(scopeWords(null, null)).toBe('')
    expect(scopeWords('Floor', null)).toBe(', Floor only')
    expect(scopeWords(null, '5L')).toBe(', 5L only')
    expect(scopeWords('Floor', '5L')).toBe(', Floor in 5L only')
  })
})

describe('clientHeadline', () => {
  test('says nothing for a range with no orders', () => {
    expect(clientHeadline([], true, 0, '3 months')).toBeNull()
    expect(clientHeadline([client('Gone', 0, 50)], true, 0, '3 months')).toBeNull()
  })

  test('names the biggest riser when the rise is at least 5% of the period', () => {
    const rows = [client('Acme', 150, 100), client('Bright', 850, 840)]
    expect(clientHeadline(rows, true, 3, '3 months')).toBe('Acme ordered 50 more boxes than in the 3 months before (100 then, 150 now).')
  })

  test('names the biggest faller, including a client who stopped altogether', () => {
    const rows = [client('Acme', 500, 480), client('Gone', 0, 90)]
    expect(clientHeadline(rows, true, 0, 'month')).toBe('Gone ordered 90 fewer boxes than in the month before (90 then, 0 now).')
  })

  test('a move of exactly 5% counts and one just under does not', () => {
    expect(clientHeadline([client('Acme', 100, 95), client('Bright', 0, 0, 1)], true, null, 'week')).toBe('Acme ordered 5 more boxes than in the week before (95 then, 100 now).')
    expect(clientHeadline([client('Acme', 100, 96)], true, 2, 'week')).toBe('2 clients ordered for the first time.')
  })

  test('a single box is a box', () => {
    expect(clientHeadline([client('Acme', 2, 1)], true, null, '10 days')).toBe('Acme ordered 1 more box than in the 10 days before (1 then, 2 now).')
  })

  test('equal moves go to the larger client now, then the name', () => {
    expect(clientHeadline([client('Zed', 60, 40), client('Acme', 80, 100)], true, null, 'week')).toMatch(/^Acme ordered 20 fewer/)
    expect(clientHeadline([client('Zed', 60, 40), client('Acme', 60, 40)], true, null, 'week')).toMatch(/^Acme ordered 20 more/)
  })

  test('falls back to first-time clients when nothing moved enough', () => {
    const rows = [client('Acme', 500, 499), client('Bright', 500, 500)]
    expect(clientHeadline(rows, true, 4, '3 months')).toBe('4 clients ordered for the first time.')
    expect(clientHeadline(rows, true, 1, '3 months')).toBe('1 client ordered for the first time.')
  })

  test('says nothing when nothing moved enough and nobody is new', () => {
    const rows = [client('Acme', 500, 499)]
    expect(clientHeadline(rows, true, 0, '3 months')).toBeNull()
    expect(clientHeadline(rows, true, null, '3 months')).toBeNull()
  })

  test('with no earlier period to compare, never talks about change', () => {
    const rows = [client('Acme', 500, 0)]
    expect(clientHeadline(rows, false, 6, '3 months')).toBe('6 clients ordered for the first time.')
    // a range that starts where the records do: "first time" means nothing either
    expect(clientHeadline(rows, false, null, '12 months')).toBeNull()
  })

  test('a period of orders with no boxes has no material move', () => {
    expect(clientHeadline([client('Acme', 0, 0, 1)], true, 1, 'week')).toBe('1 client ordered for the first time.')
  })
})

describe('concentration', () => {
  // 26 clients: 5 of 100 boxes, 15 of 20, 6 of 10 → 500 + 300 + 60 = 860
  const rows = [
    ...Array.from({ length: 5 }, (_, i) => client(`Big ${i}`, 100, 0)),
    ...Array.from({ length: 15 }, (_, i) => client(`Mid ${String(i).padStart(2, '0')}`, 20, 0)),
    ...Array.from({ length: 6 }, (_, i) => client(`Small ${i}`, 10, 0)),
    client('Gone', 0, 40),
  ]
  const c = concentration(rows)

  test('splits the period into top 5, next 15 and everyone else', () => {
    expect(c.boxes).toBe(860)
    expect(c.clients).toBe(26)
    expect(c.groups.map((g) => [g.id, g.clients, g.boxes])).toEqual([['top', 5, 500], ['next', 15, 300], ['rest', 6, 60]])
    expect(c.groups.reduce((n, g) => n + g.share, 0)).toBeCloseTo(1)
    expect(c.top.map((r) => r.name)).toEqual(['Big 0', 'Big 1', 'Big 2', 'Big 3', 'Big 4'])
  })

  test('the title states the top share and names the filter and the chosen client', () => {
    expect(concentrationTitle(c, '', null)).toBe('The top 5 clients ordered 58% of boxes')
    expect(concentrationTitle(c, ', 5L only', rows[5])).toBe('The top 5 clients ordered 58% of boxes, 5L only; Mid 00 ordered 2%')
    expect(concentrationTitle(c, '', rows[26])).toBe('The top 5 clients ordered 58% of boxes; Gone did not order')
  })

  test('parts are written to one decimal so they add up on screen', () => {
    // real figures: 4,956 + 1,421 + 1,657 of 8,034 round to 62 + 18 + 21 = 101 as whole percentages
    expect([4956, 1421, 1657].map((n) => formatShare(n / 8034))).toEqual(['61.7%', '17.7%', '20.6%'])
    expect(formatShare(1)).toBe('100%')
    expect(formatShare(0.5)).toBe('50%')
  })

  test('five or fewer clients are simply everyone', () => {
    const few = concentration([client('Acme', 30, 0), client('Bright', 10, 0)])
    expect(few.groups.map((g) => g.clients)).toEqual([2, 0, 0])
    expect(concentrationTitle(few, '', null)).toBe('2 clients ordered all 40 boxes')
  })

  test('no boxes is said, not drawn', () => {
    const none = concentration([client('Gone', 0, 5)])
    expect(none.boxes).toBe(0)
    expect(none.groups.every((g) => g.share === 0)).toBe(true)
    expect(concentrationTitle(none, ', Floor only', null)).toBe('No boxes ordered, Floor only')
  })
})

describe('biggestChanges', () => {
  const rows = [client('Up big', 300, 100), client('Up small', 12, 10), client('Flat', 50, 50), client('Down', 20, 90), client('Gone', 0, 40)]

  test('keeps the largest moves either way, ordered from biggest rise to biggest fall', () => {
    const { rows: top, moved } = biggestChanges(rows, 3)
    expect(moved).toBe(4)
    expect(top.map((r) => [r.name, r.boxes - r.prevBoxes])).toEqual([['Up big', 200], ['Gone', -40], ['Down', -70]])
  })

  test('a client whose boxes did not change is not a change', () => {
    expect(biggestChanges([client('Flat', 50, 50)]).rows).toEqual([])
  })

  test('the title names the biggest rise and fall, the filter, and the chosen client', () => {
    const top = biggestChanges(rows).rows
    expect(changesTitle(top, '', null, '3 months')).toBe('Up big rose most (+200 boxes); Down fell most (−70)')
    expect(changesTitle(top, ', 5L only', rows[1], '3 months')).toBe('Up big rose most (+200 boxes); Down fell most (−70), 5L only; Up small went from 10 to 12')
    // already named: no need to say it twice
    expect(changesTitle(top, '', rows[0], '3 months')).toBe('Up big rose most (+200 boxes); Down fell most (−70)')
  })

  test('the title copes with rises only, falls only and nothing', () => {
    expect(changesTitle([rows[0]], '', null, '3 months')).toBe('Up big rose most (+200 boxes)')
    expect(changesTitle([rows[3]], '', null, '3 months')).toBe('Down fell most (−70)')
    expect(changesTitle([], ', Floor only', null, 'month')).toBe("No client's boxes changed against the month before, Floor only")
  })
})

describe('ordering rhythm', () => {
  const range = { from: '2026-10-13', to: '2026-11-23' } // 42 days: six 7-day blocks
  const { buckets, grain } = bucketsFor(range)
  const current = [
    order('Acme', '2026-10-13', [line('p1', '5L', 4)]),
    order('Acme', '2026-10-19', [line('p1', '5L', 6), line('p2', '750ml', 10)]),
    order('Acme', '2026-11-23', [line('p2', '5L', 20), line('p1', '750ml', 99, true)]),
    order('Bright', '2026-11-01', [line('p3', '5L', 8)]),
    order('Corner', '2026-11-02', [line('p1', '5L', 1)]),
  ]
  const totals = clientTotals(current, [], clientNames(current))
  const top2 = totals.slice(0, 2)

  test('boxes and orders land in the bucket the order was placed in', () => {
    expect(grain).toBe('week')
    const rows = rhythmRows(current, buckets, top2)
    expect(rows.map((r) => r.name)).toEqual(['Acme', 'Bright'])
    expect(rows[0].cells).toEqual([20, 0, 0, 0, 0, 20])
    expect(rows[0].orders).toEqual([2, 0, 0, 0, 0, 1])
    expect(rows[1].cells).toEqual([0, 0, 8, 0, 0, 0])
  })

  test('the title counts the steady clients, or reads the chosen one', () => {
    const rows = rhythmRows(current, buckets, top2)
    expect(rhythmTitle(rows, 'week', '', null)).toBe('0 of the top 2 clients ordered in more than half of the 6 seven-day blocks')
    expect(rhythmTitle(rows, 'week', ', 5L only', { key: 'acme', name: 'Acme' })).toBe('Acme ordered in 2 of 6 seven-day blocks, 5L only')
    expect(rhythmTitle(rows, 'week', '', { key: 'corner', name: 'Corner' })).toBe('0 of the top 2 clients ordered in more than half of the 6 seven-day blocks; Corner is not among them')
    expect(rhythmTitle(rows.slice(0, 1), 'month', '', null)).toBe('Acme ordered in 2 of 6 calendar months')
    expect(rhythmTitle([], 'day', ', Floor only', null)).toBe('No client ordered, Floor only')
  })

  test('the best-selling products make the columns, empties left out', () => {
    expect(mixProducts(current)).toEqual([
      { key: 'p2', name: 'P2', boxes: 30 }, { key: 'p1', name: 'P1', boxes: 11 }, { key: 'p3', name: 'P3', boxes: 8 },
    ])
    expect(mixProducts(current, 1).map((p) => p.key)).toEqual(['p2'])
  })

  test('a row of the product view is that client’s own split, adding up to at most 1', () => {
    const products = mixProducts(current)
    const rows = mixRows(current, products, top2)
    expect(rows[0].cells).toEqual([0.75, 0.25, 0])
    expect(rows[0].orders).toEqual([30, 10, 0])
    expect(rows[1].cells).toEqual([0, 0, 1])
    // with only the best seller as a column, the rest of the basket is simply not shown
    expect(mixRows(current, products.slice(0, 1), top2)[0].cells).toEqual([0.75])
  })

  test('the product title names the commonest leading product, or the chosen client’s', () => {
    const products = mixProducts(current)
    const rows = mixRows(current, products, totals)
    expect(mixTitle(rows, products, '', null)).toBe('P2 is the biggest line for 1 of the top 3 clients')
    expect(mixTitle(rows, products, ', 5L only', { key: 'bright', name: 'Bright' })).toBe("100% of Bright's boxes are P3, 5L only")
    expect(mixTitle(rows.slice(0, 1), products, '', { key: 'zed', name: 'Zed' })).toBe('P2 is the biggest line for 1 of the top 1 clients; Zed is not among them')
    expect(mixTitle([], products, '', null)).toBe('No boxes ordered')
  })

  test('a client with none of the listed products is said so', () => {
    const products = mixProducts(current, 1)
    const rows = mixRows(current, products, totals)
    expect(mixTitle(rows, products, '', { key: 'bright', name: 'Bright' })).toBe('Bright ordered none of the top 1 products')
  })
})

describe('heat classes', () => {
  test('breaks split the filled cells into four classes on tidy, rising numbers', () => {
    expect(heatBreaks([0, 0, 1, 2, 3, 4, 6, 8, 12, 18, 24, 40, 90, 300])).toEqual([4, 10, 40])
    // very few values still give three rising breaks
    expect(heatBreaks([5])).toEqual([5, 6, 7])
    expect(heatBreaks([1, 1, 1, 1])).toEqual([2, 3, 4])
    expect(heatBreaks([])).toEqual([2, 3, 4])
  })

  test('zero is its own class, never the palest filled one', () => {
    const b = [4, 12, 40]
    expect([0, 1, 3, 4, 11, 12, 39, 40, 500].map((v) => heatClass(v, b))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4])
    expect([0, 0.05, 0.1, 0.24, 0.25, 0.5, 1].map((v) => heatClass(v, SHARE_BREAKS))).toEqual([0, 1, 2, 2, 3, 4, 4])
  })

  test('a share is classed on the whole percentage printed for it, so the cell and the key agree', () => {
    // 24.6% is printed "25%": it belongs in "25–49%", not "10–24%". Likewise 9.6% reads "10%" and 49.5% reads "50%".
    expect([0.246, 0.2449, 0.096, 0.094, 0.495, 0.494].map((v) => shareClass(v))).toEqual([3, 2, 2, 1, 4, 3])
    expect([0, 0.05, 0.1, 0.24, 0.25, 0.5, 1].map((v) => shareClass(v))).toEqual([0, 1, 2, 2, 3, 4, 4])
    // a share too small to round to 1% is still an order, never an empty slot
    expect(shareClass(0.004)).toBe(1)
  })

  test('the key states each class in numbers', () => {
    expect(heatKey([4, 12, 40], false)).toEqual(['1–3', '4–11', '12–39', '40 or more'])
    expect(heatKey([2, 3, 4], false)).toEqual(['1', '2', '3', '4 or more'])
    expect(heatKey(SHARE_BREAKS, true)).toEqual(['under 10%', '10–24%', '25–49%', '50% or more'])
  })
})

describe('order pattern', () => {
  const rows = [client('Often', 100, 0, 10), client('Seldom', 300, 0, 1), client('Middling', 60, 0, 3), client('Gone', 0, 10)]

  test('one point per active client: orders against boxes per order', () => {
    expect(orderPattern(rows)).toEqual([
      { key: 'often', name: 'Often', orders: 10, boxes: 100, perOrder: 10 },
      { key: 'seldom', name: 'Seldom', orders: 1, boxes: 300, perOrder: 300 },
      { key: 'middling', name: 'Middling', orders: 3, boxes: 60, perOrder: 20 },
    ])
  })

  test('the title gives the typical client and reads the chosen one', () => {
    const points = orderPattern(rows)
    expect(patternTitle(points, '', null)).toBe('The typical client placed 3 orders of about 20 boxes')
    expect(patternTitle(points, ', 5L only', { key: 'seldom', name: 'Seldom' })).toBe('The typical client placed 3 orders of about 20 boxes, 5L only; Seldom placed 1 order of 300.0 boxes')
    expect(patternTitle(points, '', { key: 'gone', name: 'Gone' })).toBe('The typical client placed 3 orders of about 20 boxes; Gone did not order')
    expect(patternTitle(points.slice(0, 1), '', null)).toBe('Often placed 10 orders of 10.0 boxes')
    expect(patternTitle([], ', Floor only', null)).toBe('No client ordered, Floor only')
  })
})

describe('due a reorder', () => {
  const TODAY = '2026-11-23'
  const orders = [
    // Steady: every 10 days, last one 12 days ago → not due (12 ≤ 15)
    order('Steady', '2026-10-22', [line('p1', '5L', 5)]), order('Steady', '2026-11-01', [line('p1', '5L', 7)]), order('Steady', '2026-11-11', [line('p1', '5L', 9)]),
    // Late: gaps 10 and 20 → usual 15; 40 days since → due, 2.67 times
    order('Late', '2026-09-14', [line('p1', '5L', 2)]), order('Late', '2026-09-24', [line('p1', '5L', 4)]), order('late ', '2026-10-14', [line('p1', '5L', 40)]),
    // Lost: gaps 7, 7 → usual 7; 70 days since → due, 10 times
    order('Lost', '2026-08-31', [line('p1', '5L', 1)]), order('Lost', '2026-09-07', [line('p1', '5L', 1)]), order('Lost', '2026-09-14', [line('p1', '5L', 3)]),
    // Twice: only two orders → no say
    order('Twice', '2026-01-13', [line('p1', '5L', 1)]), order('Twice', '2026-01-20', [line('p1', '5L', 1)]),
    // Same day: three orders on one day → no gap to speak of
    order('Sameday', '2026-03-02', [line('p1', '5L', 1)]), order('Sameday', '2026-03-02', [line('p1', '5L', 1)]), order('Sameday', '2026-03-02', [line('p1', '5L', 1)]),
    // Edge: gaps 10, 10; exactly 15 days since → not yet more than 1.5 times
    order('Edge', '2026-10-19', [line('p1', '5L', 1)]), order('Edge', '2026-10-29', [line('p1', '5L', 1)]), order('Edge', '2026-11-08', [line('p1', '5L', 1)]),
    // Doubled: two orders on the first day count as one ordering day → gaps 20, 4 → usual 12
    order('Doubled', '2026-10-01', [line('p1', '5L', 1)]), order('Doubled', '2026-10-01', [line('p1', '5L', 1)]),
    order('Doubled', '2026-10-21', [line('p1', '5L', 1)]), order('Doubled', '2026-10-25', [line('p1', '5L', 1)]),
  ]
  const rhythms = clientRhythms(orders, TODAY, clientNames(orders))

  test('a client’s habit comes from the whole history', () => {
    expect(rhythms.get('late')).toEqual({
      key: 'late', name: 'Late', orders: 3, first: '2026-09-14', last: '2026-10-14', usualGap: 15, daysSince: 40, usualBoxes: 4,
    })
    expect(rhythms.get('twice')!.usualGap).toBe(7)
    expect(rhythms.get('sameday')!.usualGap).toBeNull()
    expect(rhythms.get('doubled')).toMatchObject({ orders: 4, usualGap: 12, daysSince: 29 })
  })

  test('due means 3+ orders and more than 1.5 times the usual gap, furthest past first', () => {
    const due = dueForReorder(rhythms)
    expect(due.map((r) => [r.name, r.usualGap, r.daysSince])).toEqual([['Lost', 7, 70], ['Late', 15, 40], ['Doubled', 12, 29]])
    expect(due[0].ratio).toBe(10)
  })

  test('the title counts them and names the furthest past', () => {
    const due = dueForReorder(rhythms)
    expect(dueTitle(due, null)).toBe('3 clients are overdue; Lost last ordered 70 days ago against a usual 7')
    expect(dueTitle(due, { key: 'lost', name: 'Lost' })).toBe('3 clients are overdue; Lost last ordered 70 days ago against a usual 7')
    expect(dueTitle(due, { key: 'late', name: 'Late' })).toBe('3 clients are overdue; Lost last ordered 70 days ago against a usual 7; Late is at 40 against 15')
    expect(dueTitle(due, { key: 'steady', name: 'Steady' })).toBe('3 clients are overdue; Lost last ordered 70 days ago against a usual 7; Steady is not overdue')
    expect(dueTitle(due.slice(0, 1), null)).toBe('1 client is overdue; Lost last ordered 70 days ago against a usual 7')
    expect(dueTitle([], null)).toBe('No client is past its usual gap between orders')
  })
})

describe('clientDetail', () => {
  const current = [
    order('Acme', '2026-11-01', [line('p1', '5L', 10), line('p2', '750ml', 4), line('p9', '750ml', 50, true)], 'sent', 'INV-1'),
    order('acme ', '2026-11-20', [line('p1', '5L', 6), line('p3', '4L', 2)], 'wrapped'),
    order('Bright', '2026-11-02', [line('p4', '5L', 99)]),
  ]
  const previous = [order('Acme', '2026-10-01', [line('p1', '5L', 3), line('p5', '20L', 7)]), order('Bright', '2026-10-01', [line('p6', '5L', 1)])]
  const d = clientDetail('acme', current, previous, SIZES)

  test('totals for the period and the one before', () => {
    expect([d.orders, d.boxes, d.prevOrders, d.prevBoxes]).toEqual([2, 22, 1, 10])
  })

  test('the basket is ranked by boxes and leaves empties out', () => {
    expect(d.basket.map((r) => [r.name, r.boxes])).toEqual([['P1', 16], ['P2', 4], ['P3', 2]])
  })

  test('sizes keep catalogue order, with anything else last', () => {
    expect(d.sizes).toEqual([{ size: '750ml', boxes: 4 }, { size: '5L', boxes: 16 }, { size: 'Other size', boxes: 2 }])
    expect(sizeMixWords(d)).toBe('750ml 18%, 5L 73%, Other size 9%')
  })

  test('products dropped since the period before, and products added', () => {
    expect(d.dropped).toEqual(['P5'])
    expect(d.added).toEqual(['P2', 'P3'])
  })

  test('orders placed on one day are gathered so none is drawn behind another', () => {
    const mark = (id: string, placed_on: string, boxes: number) => ({ id, placed_on, boxes, status: 'sent' as const })
    const days = timelineDays([mark('c', '2026-11-20', 8), mark('a', '2026-11-01', 20), mark('b', '2026-11-01', 30), mark('d', '2026-11-01', 0)])
    expect(days.map((d) => [d.placed_on, d.boxes, d.orders.map((m) => m.boxes)])).toEqual([
      ['2026-11-01', 50, [20, 30, 0]],
      ['2026-11-20', 8, [8]],
    ])
    // every order is still there exactly once
    expect(days.flatMap((d) => d.orders)).toHaveLength(4)
    expect(timelineDays([])).toEqual([])
  })

  test('the timeline has one mark per order, oldest first', () => {
    expect(d.timeline.map((m) => [m.placed_on, m.boxes, m.status])).toEqual([['2026-11-01', 14, 'sent'], ['2026-11-20', 8, 'wrapped']])
  })

  test('a client with no orders in the period is all zeroes, with everything dropped', () => {
    const gone = clientDetail('acme', [], previous, SIZES)
    expect(gone).toMatchObject({ orders: 0, boxes: 0, prevOrders: 1, prevBoxes: 10, basket: [], sizes: [], added: [], timeline: [] })
    expect(gone.dropped).toEqual(['P1', 'P5'])
  })
})

describe('orderRows', () => {
  test('one row per order, with empties counted apart from boxes', () => {
    const orders = [order('acme', '2026-11-01', [line('p1', '5L', 10), line('p9', '750ml', 50, true)], 'booked', 'INV-7'), order('Acme', '2026-11-02', []), order('Acme', '2026-11-03', [])]
    expect(orderRows(orders, clientNames(orders))[0]).toEqual({
      id: orders[0].id, key: 'acme', placed_on: '2026-11-01', client: 'Acme', invoice: 'INV-7', status: 'booked', lines: 2, boxes: 10, empties: 50,
    })
  })
})
