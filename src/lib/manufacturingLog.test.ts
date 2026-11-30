import { buildLogRows, logTotal, type LogRecord } from './manufacturingLog'

const rec = (over: Partial<LogRecord> = {}): LogRecord => ({
  id: 'rec-1',
  created_at: '2026-08-04T21:12:00Z',   // 07:12 Melbourne, next day
  quantity: 24,
  size_code: '5L',
  source: 'manual',
  product_name: 'Citrus Degreaser',
  actor_name: 'Ben',
  ...over,
})

test('rows read newest first — the run that just went through is at the top', () => {
  const rows = buildLogRows([
    rec({ created_at: '2026-08-04T23:47:00Z', product_name: 'Latest' }),
    rec({ created_at: '2026-08-04T21:12:00Z', product_name: 'Earliest' }),
    rec({ created_at: '2026-08-04T23:40:00Z', product_name: 'Middle' }),
  ])
  expect(rows.map((r) => r.product)).toEqual(['Latest', 'Middle', 'Earliest'])
})

test('times are Melbourne clock times, not the browser\'s', () => {
  // 21:12 UTC on 4 Aug is 07:12 on 5 Aug in Melbourne
  expect(buildLogRows([rec()])[0].time).toBe('07:12')
  // and the afternoon stays the afternoon: 24-hour, so 15:30 can't read as 3:30am
  expect(buildLogRows([rec({ created_at: '2026-08-05T05:30:00Z' })])[0].time).toBe('15:30')
})

test('a wrap-inferred run is flagged, a recorded one is not', () => {
  expect(buildLogRows([rec({ source: 'wrap_inferred' })])[0].fromWrap).toBe(true)
  expect(buildLogRows([rec()])[0].fromWrap).toBe(false)
})

test('a record with no actor is readable rather than blank', () => {
  expect(buildLogRows([rec({ actor_name: null })])[0].who).toBe('—')
})

test('a record whose product has since gone says so', () => {
  expect(buildLogRows([rec({ product_name: null })])[0].product).toBe('(removed product)')
})

test('the record id rides along so a row can be edited', () => {
  expect(buildLogRows([rec({ id: 'abc' })])[0].id).toBe('abc')
})

test('rows get distinct keys even when two runs share a timestamp', () => {
  const rows = buildLogRows([rec(), rec()])
  expect(new Set(rows.map((r) => r.key)).size).toBe(2)
})

test('the total counts wrap-inferred boxes too, matching the Made report', () => {
  const rows = buildLogRows([rec({ quantity: 24 }), rec({ quantity: 6, source: 'wrap_inferred' })])
  expect(logTotal(rows)).toBe(30)
})

test('an empty day totals nothing rather than breaking', () => {
  expect(logTotal(buildLogRows([]))).toBe(0)
})
