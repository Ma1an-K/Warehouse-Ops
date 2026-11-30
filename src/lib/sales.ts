import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { addDays } from './payweek'

// Sales figures are counted in units — orders, boxes, customers. There is no
// price anywhere in the order tables, so nothing here is, or may become, money.
//
// An order lives in exactly one of two tables: `orders` while it is being
// worked, `order_archive` once it has been sent. "Orders placed" therefore has
// to read both, or the newest weeks fall off a cliff that is not real.

export type SalesStatus = 'sent' | 'in_progress' | 'wrapped' | 'booked'
export type SalesLine = { product_id: string | null; product_name: string; size_code: string | null; qty: number; is_empty: boolean }
/** One order, whichever table it came from. `placed_on` is a Melbourne calendar day. */
export type SalesOrder = { id: string; customer: string; invoice: string | null; placed_on: string; status: SalesStatus; lines: SalesLine[] }
export type SalesProduct = { id: string; name: string; colour_hex: string | null }
export type SalesData = { orders: SalesOrder[]; products: SalesProduct[]; sizes: string[] }

/** PostgREST returns at most this many parent rows per request (`max_rows`). */
const PAGE = 1000

type RawArchiveLine = { product_id: string | null; product_name: string; size_code: string | null; qty_needed: number; is_empty: boolean }
type RawArchive = { id: string; customer_name: string; invoice_number: string | null; ordered_on: string; order_archive_lines: RawArchiveLine[] | null }
type RawLiveLine = { product_id: string; size_code: string; qty_needed: number; is_empty: boolean; products: { name: string } | null }
type RawLive = { id: string; customer_name: string; invoice_number: string | null; created_at: string; status: string; order_lines: RawLiveLine[] | null }

/** The Melbourne calendar day of an instant — the same rule the archive uses for `ordered_on`. */
export const melbourneDate = (at: string): string =>
  new Date(at).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })

async function fetchArchive(): Promise<SalesOrder[]> {
  const out: SalesOrder[] = []
  // A stable order, so a page boundary can never skip or repeat a row.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('order_archive')
      .select('id, customer_name, invoice_number, ordered_on, order_archive_lines(product_id, product_name, size_code, qty_needed, is_empty)')
      .order('ordered_on').order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as unknown as RawArchive[]
    for (const r of rows) {
      out.push({
        id: r.id, customer: r.customer_name, invoice: r.invoice_number, placed_on: r.ordered_on, status: 'sent',
        lines: (r.order_archive_lines ?? []).map((l) => ({
          product_id: l.product_id, product_name: l.product_name, size_code: l.size_code,
          qty: l.qty_needed, is_empty: l.is_empty,
        })),
      })
    }
    if (rows.length < PAGE) return out
  }
}

async function fetchLive(): Promise<SalesOrder[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, customer_name, invoice_number, created_at, status, order_lines(product_id, size_code, qty_needed, is_empty, products(name))')
    // A sent order is moved to the archive; should one ever linger here as
    // completed, counting it would count it twice.
    .in('status', ['in_progress', 'wrapped', 'booked'])
    .order('created_at').order('id')
  if (error) throw error
  return ((data ?? []) as unknown as RawLive[]).map((r) => ({
    id: r.id, customer: r.customer_name, invoice: r.invoice_number, placed_on: melbourneDate(r.created_at),
    status: r.status as SalesStatus,
    lines: (r.order_lines ?? []).map((l) => ({
      product_id: l.product_id, product_name: l.products?.name ?? '', size_code: l.size_code,
      qty: l.qty_needed, is_empty: l.is_empty,
    })),
  }))
}

async function fetchProducts(): Promise<SalesProduct[]> {
  const { data, error } = await supabase.from('products').select('id, name, colour_hex').order('name')
  if (error) throw error
  return (data ?? []) as SalesProduct[]
}

async function fetchSizes(): Promise<string[]> {
  const { data, error } = await supabase.from('sizes').select('code, sort_order').order('sort_order')
  if (error) throw error
  return ((data ?? []) as { code: string }[]).map((s) => s.code)
}

/**
 * The whole sales history in one cached read: about 1,100 orders and 6,000
 * lines, a few hundred KB. Everything on the Sales page is computed from it in
 * the browser, so changing a filter never waits on the network. The full
 * history is needed in any case to know which customers are new.
 */
export function useSalesData() {
  return useQuery({
    queryKey: ['sales', 'history'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<SalesData> => {
      const [archive, live, products, sizes] = await Promise.all([fetchArchive(), fetchLive(), fetchProducts(), fetchSizes()])
      return { orders: [...archive, ...live], products, sizes }
    },
  })
}

// ---------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------

/** An inclusive run of calendar days, YYYY-MM-DD. */
export type Range = { from: string; to: string }

/** Days since the epoch for a calendar day, so two days can be subtracted. */
export const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

export const daysIn = (r: Range): number => dayNumber(r.to) - dayNumber(r.from) + 1

/** The run of the same length that ends the day before `r` starts. */
export function previousRange(r: Range): Range {
  const n = daysIn(r)
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) }
}

/** The last `weeks` whole weeks, ending on `today`. */
export const weeksEnding = (today: string, weeks: number): Range =>
  ({ from: addDays(today, -(weeks * 7 - 1)), to: today })

// ---------------------------------------------------------------------------
// Periods: a number of calendar months ending today, or a custom run of days
// ---------------------------------------------------------------------------

/**
 * The same day of the month `months` away. A day the target month does not have
 * falls back to that month's last day: 31 Mar less one month is 28 (or 29) Feb.
 */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, last))
  return first.toISOString().slice(0, 10)
}

/** The last `months` calendar months, ending on `today`: 23 Nov and 3 gives 24 Aug to 23 Nov. */
export const monthsEnding = (today: string, months: number): Range =>
  ({ from: addDays(addMonths(today, -months), 1), to: today })

/** The `months` calendar months that end the day before `monthsEnding(today, months)` starts. */
export const monthsBefore = (today: string, months: number): Range =>
  ({ from: addDays(addMonths(today, -2 * months), 1), to: addMonths(today, -months) })

export const MONTH_PRESETS = [1, 3, 6, 9, 12] as const
export type MonthPreset = (typeof MONTH_PRESETS)[number]
export const DEFAULT_MONTHS: MonthPreset = 3

export type Period = { kind: 'months'; months: MonthPreset } | { kind: 'custom'; range: Range }

export const periodRange = (period: Period, today: string): Range =>
  (period.kind === 'months' ? monthsEnding(today, period.months) : period.range)

/** What a period is compared with: the months before a preset, the same number of days before a custom range. */
export const comparisonRange = (period: Period, today: string): Range =>
  (period.kind === 'months' ? monthsBefore(today, period.months) : previousRange(period.range))

/** "3 months", "month", "53 days" — for "the 3 months before". */
export const periodWords = (period: Period): string =>
  (period.kind === 'months' ? (period.months === 1 ? 'month' : `${period.months} months`) : spanWords(daysIn(period.range)))

/** One month is read day by day, three in 7-day blocks, six and more by calendar month. */
export const periodGrain = (period: Period): Grain =>
  (period.kind === 'custom' ? grainFor(period.range) : period.months <= 1 ? 'day' : period.months <= 3 ? 'week' : 'month')

const isDay = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value

/**
 * The period an address asks for: `period=6m`, or `from` and `to` for a custom
 * range. Anything else, or a range that runs backwards, is the default.
 */
export function parsePeriod(query: { get: (key: string) => string | null }): Period {
  const from = query.get('from'), to = query.get('to')
  if (isDay(from) && isDay(to) && from <= to) return { kind: 'custom', range: { from, to } }
  const months = Number(/^(\d{1,2})m$/.exec(query.get('period') ?? '')?.[1])
  const preset = MONTH_PRESETS.find((m) => m === months)
  return { kind: 'months', months: preset ?? DEFAULT_MONTHS }
}

/** The first day any order was placed, or null when there are none. */
export function historyStart(orders: SalesOrder[]): string | null {
  let first: string | null = null
  for (const o of orders) if (first === null || o.placed_on < first) first = o.placed_on
  return first
}

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

export const OTHER_SIZE = 'Other size'

/** A line's size as the catalogue knows it; anything else is grouped. */
export const sizeOf = (line: SalesLine, sizes: string[]): string =>
  line.size_code !== null && sizes.includes(line.size_code) ? line.size_code : OTHER_SIZE

/** Stable identity for a product on a line, even if the catalogue row has gone. */
export const productKey = (line: SalesLine): string => line.product_id ?? `name:${line.product_name}`

export type SalesFilter = { productId: string | null; size: string | null }
export const NO_FILTER: SalesFilter = { productId: null, size: null }

/**
 * Orders placed inside `range`. With a product or size chosen, an order counts
 * only if it holds boxes of it — at least one matching line that is not empty
 * bottles — and only its matching lines are kept. So every total downstream is
 * "of this product", not "of orders that mention it", and an order whose only
 * 750ml line is empty bottles is not an order of 750ml. With nothing chosen
 * every order counts, whatever is on it.
 */
export function ordersIn(orders: SalesOrder[], range: Range, filter: SalesFilter, sizes: string[]): SalesOrder[] {
  const narrowed = filter.productId !== null || filter.size !== null
  const out: SalesOrder[] = []
  for (const o of orders) {
    if (o.placed_on < range.from || o.placed_on > range.to) continue
    if (!narrowed) { out.push(o); continue }
    const lines = o.lines.filter((l) =>
      (filter.productId === null || l.product_id === filter.productId) &&
      (filter.size === null || sizeOf(l, sizes) === filter.size))
    if (lines.some((l) => !l.is_empty)) out.push({ ...o, lines })
  }
  return out
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------

/** Customers are free text: the same name in a different case or padding is one customer. */
export const customerKey = (name: string): string => name.replace(/^ +| +$/g, '').toLowerCase()

/** Boxes on an order. Empty bottles are not boxes of product and never count. */
export const boxesOf = (o: SalesOrder): number =>
  o.lines.reduce((sum, l) => sum + (l.is_empty ? 0 : l.qty), 0)

export type Totals = { orders: number; boxes: number; boxesPerOrder: number | null; customers: number }

export function totals(orders: SalesOrder[]): Totals {
  const boxes = orders.reduce((sum, o) => sum + boxesOf(o), 0)
  const customers = new Set(orders.map((o) => customerKey(o.customer))).size
  return { orders: orders.length, boxes, boxesPerOrder: orders.length > 0 ? boxes / orders.length : null, customers }
}

export type Change = { diff: number; pct: number | null }

/** Movement from `before` to `now`. No percentage against nothing. */
export function change(now: number, before: number): Change {
  return { diff: now - before, pct: before === 0 ? null : ((now - before) / before) * 100 }
}

/** Each customer's first order date across the whole history, unfiltered. */
export function firstOrderDates(orders: SalesOrder[]): Map<string, string> {
  const first = new Map<string, string>()
  for (const o of orders) {
    const k = customerKey(o.customer)
    const seen = first.get(k)
    if (seen === undefined || o.placed_on < seen) first.set(k, o.placed_on)
  }
  return first
}

/** How many of the customers in `orders` placed their first order ever inside `range`. */
export function newCustomers(orders: SalesOrder[], range: Range, first: Map<string, string>): number {
  const fresh = new Set<string>()
  for (const o of orders) {
    const k = customerKey(o.customer)
    const d = first.get(k)
    if (d !== undefined && d >= range.from && d <= range.to) fresh.add(k)
  }
  return fresh.size
}

// ---------------------------------------------------------------------------
// Time buckets
// ---------------------------------------------------------------------------

export type Grain = 'day' | 'week' | 'month'
/** `partial` marks a week or month the range only partly covers. */
export type Bucket = { from: string; to: string; label: string; tick: string; partial: boolean }

const fmt = (date: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' })

export const shortDate = (date: string): string => fmt(date, { day: 'numeric', month: 'short' })
export const longDate = (date: string): string => fmt(date, { day: 'numeric', month: 'short', year: 'numeric' })

/** Bars never get thinner than a readable mark: days, then 7-day blocks, then months. */
export function grainFor(range: Range): Grain {
  const n = daysIn(range)
  if (n <= 35) return 'day'
  if (n <= 190) return 'week'
  return 'month'
}

export function bucketsFor(range: Range, as?: Grain): { grain: Grain; buckets: Bucket[] } {
  const grain = as ?? grainFor(range)
  const buckets: Bucket[] = []

  if (grain === 'day') {
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      buckets.push({ from: d, to: d, label: fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''), tick: shortDate(d), partial: false })
    }
  } else if (grain === 'week') {
    // Counted back from the last day, so the newest block always ends on it and
    // only the oldest one can be short.
    for (let to = range.to; to >= range.from; to = addDays(to, -7)) {
      const start = addDays(to, -6)
      const from = start < range.from ? range.from : start
      buckets.unshift({ from, to, label: from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`, tick: shortDate(from), partial: start < range.from })
    }
  } else {
    let cursor = `${range.from.slice(0, 7)}-01`
    while (cursor <= range.to) {
      const [y, m] = cursor.split('-').map(Number)
      const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
      const from = cursor < range.from ? range.from : cursor
      const to = monthEnd > range.to ? range.to : monthEnd
      buckets.push({
        from, to, label: fmt(cursor, { month: 'long', year: 'numeric' }), tick: fmt(cursor, { month: 'short' }),
        partial: from !== cursor || to !== monthEnd,
      })
      cursor = addDays(monthEnd, 1)
    }
  }
  return { grain, buckets }
}

/** The same buckets, moved back by `days` — the matching slots of the previous period. */
export const shiftBuckets = (buckets: Bucket[], days: number): Bucket[] =>
  buckets.map((b) => ({ ...b, from: addDays(b.from, -days), to: addDays(b.to, -days) }))

/**
 * For each bucket of a period, the bucket of the period before that lines up
 * with it, counting back from each period's last day — or null where the period
 * before has no slot of the same length. A month of 31 days has one more day
 * than the 30-day month before it: that day has no match, and saying "0" for it
 * would be a figure for a day outside the comparison.
 */
export function matchingBuckets(buckets: Bucket[], previous: Bucket[]): (Bucket | null)[] {
  const offset = buckets.length - previous.length
  return buckets.map((b, i) => {
    const match = previous[i - offset]
    return match !== undefined && daysIn(match) === daysIn(b) ? match : null
  })
}

export type Point = { orders: number; boxes: number }

export function seriesFor(orders: SalesOrder[], buckets: Bucket[]): Point[] {
  const points: Point[] = buckets.map(() => ({ orders: 0, boxes: 0 }))
  for (const o of orders) {
    const i = buckets.findIndex((b) => o.placed_on >= b.from && o.placed_on <= b.to)
    if (i < 0) continue
    points[i].orders += 1
    points[i].boxes += boxesOf(o)
  }
  return points
}

// ---------------------------------------------------------------------------
// Breakdowns
// ---------------------------------------------------------------------------

export type ProductRow = { key: string; product_id: string | null; name: string; boxes: number; prev: number }

/** Boxes by product, now and in the previous period. Sorted by boxes now, largest first. */
export function productRows(current: SalesOrder[], previous: SalesOrder[]): ProductRow[] {
  const rows = new Map<string, ProductRow>()
  const add = (orders: SalesOrder[], field: 'boxes' | 'prev') => {
    for (const o of orders) for (const l of o.lines) {
      if (l.is_empty) continue
      const key = productKey(l)
      let row = rows.get(key)
      if (!row) { row = { key, product_id: l.product_id, name: l.product_name, boxes: 0, prev: 0 }; rows.set(key, row) }
      row[field] += l.qty
    }
  }
  add(current, 'boxes')
  add(previous, 'prev')
  return [...rows.values()].sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name))
}

export type Movers = { rises: ProductRow[]; falls: ProductRow[] }

/** The products whose boxes moved most against the previous period, either way. */
export function movers(rows: ProductRow[], limit: number): Movers {
  const byMove = (a: ProductRow, b: ProductRow) =>
    Math.abs(b.boxes - b.prev) - Math.abs(a.boxes - a.prev) || a.name.localeCompare(b.name)
  return {
    rises: rows.filter((r) => r.boxes > r.prev).sort(byMove).slice(0, limit),
    falls: rows.filter((r) => r.boxes < r.prev).sort(byMove).slice(0, limit),
  }
}

export type SizeRow = { size: string; boxes: number; prev: number }

/** Boxes by size in catalogue order (smallest bottle first), with anything else last. */
export function sizeRows(current: SalesOrder[], previous: SalesOrder[], sizes: string[]): SizeRow[] {
  const rows = new Map<string, SizeRow>([...sizes, OTHER_SIZE].map((size) => [size, { size, boxes: 0, prev: 0 }]))
  const add = (orders: SalesOrder[], field: 'boxes' | 'prev') => {
    for (const o of orders) for (const l of o.lines) if (!l.is_empty) rows.get(sizeOf(l, sizes))![field] += l.qty
  }
  add(current, 'boxes')
  add(previous, 'prev')
  return [...rows.values()].filter((r) => r.size !== OTHER_SIZE || r.boxes > 0 || r.prev > 0)
}

export type CustomerRow = {
  key: string; name: string
  orders: number; boxes: number
  prevOrders: number; prevBoxes: number
  lastOrder: string; isNew: boolean
}

/** One row per customer who ordered in the current period. */
export function customerRows(current: SalesOrder[], previous: SalesOrder[], range: Range, first: Map<string, string>): CustomerRow[] {
  const rows = new Map<string, CustomerRow>()
  const spellings = new Map<string, Map<string, number>>()
  for (const o of current) {
    const key = customerKey(o.customer)
    let row = rows.get(key)
    if (!row) {
      const d = first.get(key)
      row = { key, name: o.customer.trim(), orders: 0, boxes: 0, prevOrders: 0, prevBoxes: 0, lastOrder: o.placed_on, isNew: d !== undefined && d >= range.from && d <= range.to }
      rows.set(key, row)
      spellings.set(key, new Map())
    }
    row.orders += 1
    row.boxes += boxesOf(o)
    if (o.placed_on > row.lastOrder) row.lastOrder = o.placed_on
    const seen = spellings.get(key)!
    seen.set(o.customer.trim(), (seen.get(o.customer.trim()) ?? 0) + 1)
  }
  for (const o of previous) {
    const row = rows.get(customerKey(o.customer))
    if (!row) continue
    row.prevOrders += 1
    row.prevBoxes += boxesOf(o)
  }
  // Show the spelling used most often, so the row reads the way the office writes it.
  for (const [key, seen] of spellings) {
    let best = rows.get(key)!.name, count = 0
    for (const [name, n] of seen) if (n > count) { best = name; count = n }
    rows.get(key)!.name = best
  }
  return [...rows.values()].sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name))
}

export type PipelineRow = { status: Exclude<SalesStatus, 'sent'>; orders: number; boxes: number }

/** Orders placed but not sent yet, by how far along they are. A "now" figure: no date range. */
export function pipeline(orders: SalesOrder[]): PipelineRow[] {
  const stages: PipelineRow['status'][] = ['in_progress', 'wrapped', 'booked']
  return stages.map((status) => {
    const mine = orders.filter((o) => o.status === status)
    return { status, orders: mine.length, boxes: mine.reduce((sum, o) => sum + boxesOf(o), 0) }
  })
}

// ---------------------------------------------------------------------------
// Words and numbers
// ---------------------------------------------------------------------------

export const formatCount = (n: number): string => Math.round(n).toLocaleString('en-AU')

/** "1 order", "2 orders", "1,204 boxes" — a count with its noun in the right number. */
export const countNoun = (n: number, one: string, many = `${one}s`): string =>
  `${formatCount(n)} ${Math.round(n) === 1 ? one : many}`

export const formatRatio = (n: number | null): string =>
  n === null ? '–' : n.toLocaleString('en-AU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "12%", never "0%" for a movement that is real but small. */
export function formatPct(pct: number): string {
  const abs = Math.abs(pct)
  if (abs > 0 && abs < 1) return '<1%'
  return `${Math.round(abs)}%`
}

/**
 * The parts of a whole as whole percentages that never add up to more than the
 * parts really come to, and to exactly that (100 when they cover the whole)
 * whenever it can be done fairly. Each part is rounded down, then the points
 * still owed go to the parts with the largest remainders. Equal parts always
 * print the same figure: if a point cannot go to all of them it goes to none,
 * and the list reads 99 rather than calling one of two equal rows the larger.
 * No figure is ever a full point from the truth.
 */
export function wholeShares(values: number[], total: number): number[] {
  if (!(total > 0)) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) / total) * 100)
  const shares = exact.map(Math.floor)
  let owed = Math.round(exact.reduce((a, b) => a + b, 0)) - shares.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest || values[b.i] - values[a.i] || a.i - b.i)
  for (let n = 0; n < order.length && owed > 0;) {
    let end = n + 1
    while (end < order.length && values[order[end].i] === values[order[n].i]) end += 1
    if (end - n > owed) break
    for (let k = n; k < end; k++) shares[order[k].i] += 1
    owed -= end - n
    n = end
  }
  return shares
}

/** How much of a 0–100% track a part's bar covers: its exact share of the whole, as a percentage. */
export const barShare = (value: number, total: number): number => (total > 0 ? (Math.max(0, value) / total) * 100 : 0)

/** A whole-percentage share as printed: "19%", and "<1%" for a part that is real but rounds to nothing. */
export const shareWords = (share: number, value: number): string => (share === 0 && value > 0 ? '<1%' : `${share}%`)

/** "13 weeks", "10 days", "week" — for "on the 13 weeks before". */
export function spanWords(days: number): string {
  if (days % 7 === 0) return days === 7 ? 'week' : `${days / 7} weeks`
  return days === 1 ? 'day' : `${days} days`
}

const direction = (pct: number): 'up' | 'down' | 'level' => (Math.abs(pct) < 1 ? 'level' : pct > 0 ? 'up' : 'down')

/**
 * The page's opening sentence: how sales are going, in words. Orders lead; boxes
 * are mentioned when they tell a different story. `span` names the period, as
 * `periodWords` gives it: "3 months", "month", "53 days".
 */
export function headline(now: Totals, before: Totals | null, span: string): string {
  if (now.orders === 0) return 'No orders were placed in this range.'
  const plain = `${countNoun(now.orders, 'order')} and ${countNoun(now.boxes, 'box', 'boxes')} in this range.`
  if (before === null || before.orders === 0) return plain
  const o = change(now.orders, before.orders).pct!
  const b = change(now.boxes, before.boxes).pct
  const od = direction(o)
  const lead = od === 'level' ? `Orders are level with the ${span} before` : `Orders are ${od} ${formatPct(o)} on the ${span} before`
  if (b === null) return `${lead}.`
  const bd = direction(b)
  if (bd === od) return od === 'level' ? `${lead}, and so are boxes.` : `${lead}, and boxes are ${bd} ${formatPct(b)}.`
  return bd === 'level' ? `${lead}, while boxes are level.` : `${lead}, but boxes are ${bd} ${formatPct(b)}.`
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/**
 * What the trend chart shows, as a sentence. 7-day blocks are steady enough to
 * compare the newest with the ones before it; days and part-months are not, so
 * those name the busiest bucket instead.
 */
export function trendTitle(points: Point[], buckets: Bucket[], grain: Grain, metric: keyof Point): string {
  const noun = metric === 'orders' ? 'orders' : 'boxes'
  const say = (n: number) => (metric === 'orders' ? countNoun(n, 'order') : countNoun(n, 'box', 'boxes'))
  const values = points.map((p) => p[metric])
  const total = values.reduce((a, b) => a + b, 0)
  if (total === 0) return `No ${noun} in this range`
  if (grain === 'week') {
    const earlier = values.slice(0, -1).filter((_, i) => !buckets[i].partial)
    const latest = values[values.length - 1]
    if (earlier.length >= 2 && mean(earlier) > 0) {
      const avg = mean(earlier)
      const pct = ((latest - avg) / avg) * 100
      const versus = Math.abs(pct) < 1 ? 'in line with' : `${formatPct(pct)} ${pct > 0 ? 'above' : 'below'}`
      // A mean, and called one: "usual" on this page is kept for the middle value.
      return `${say(latest)} in the latest 7 days, ${versus} the average of ${formatCount(avg)} per 7 days before that`
    }
  }
  if (values.length < 2) return `${say(total)} in this range`
  const peak = values.indexOf(Math.max(...values))
  return `${buckets[peak].label} was the busiest ${grain === 'week' ? '7 days' : grain}, with ${say(values[peak])}`
}

export type LapsedRow = { key: string; name: string; prevOrders: number; prevBoxes: number }

/** Customers who ordered in the previous period and have not ordered in this one. */
export function lapsedCustomers(current: SalesOrder[], previous: SalesOrder[]): LapsedRow[] {
  const active = new Set(current.map((o) => customerKey(o.customer)))
  const rows = new Map<string, LapsedRow>()
  for (const o of previous) {
    const key = customerKey(o.customer)
    if (active.has(key)) continue
    let row = rows.get(key)
    if (!row) { row = { key, name: o.customer.trim(), prevOrders: 0, prevBoxes: 0 }; rows.set(key, row) }
    row.prevOrders += 1
    row.prevBoxes += boxesOf(o)
  }
  return [...rows.values()].sort((a, b) => b.prevBoxes - a.prevBoxes || a.name.localeCompare(b.name))
}
