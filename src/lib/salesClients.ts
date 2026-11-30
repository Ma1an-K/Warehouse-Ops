import {
  boxesOf, countNoun, customerKey, dayNumber, formatCount, formatPct, formatRatio, productKey, shareWords, sizeOf, wholeShares,
  type Bucket, type Grain, type SalesOrder, type SalesStatus,
} from './sales'

// Everything the Clients section shows, derived from the order history already
// in memory. Pure functions only: no hooks, no network, no clock (today is
// passed in), so each figure can be checked against SQL and each sentence
// against a test.

/** The middle value. With an even count, halfway between the two middle ones. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const xs = [...values].sort((a, b) => a - b)
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 === 1 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}

/** Each client's name in the spelling the office uses most, across the whole history. */
export function clientNames(orders: SalesOrder[]): Map<string, string> {
  const seen = new Map<string, Map<string, number>>()
  for (const o of orders) {
    const key = customerKey(o.customer)
    const name = o.customer.trim()
    let spellings = seen.get(key)
    if (!spellings) { spellings = new Map(); seen.set(key, spellings) }
    spellings.set(name, (spellings.get(name) ?? 0) + 1)
  }
  const names = new Map<string, string>()
  for (const [key, spellings] of seen) {
    let best = '', count = 0
    // A tie goes to the spelling that sorts first, so the choice never flickers.
    for (const [name, n] of spellings) if (n > count || (n === count && name < best)) { best = name; count = n }
    names.set(key, best)
  }
  return names
}

export type ClientTotal = { key: string; name: string; orders: number; boxes: number; prevOrders: number; prevBoxes: number }

/** One row per client with an order in either period. Largest by boxes now first. */
export function clientTotals(current: SalesOrder[], previous: SalesOrder[], names: Map<string, string>): ClientTotal[] {
  const rows = new Map<string, ClientTotal>()
  const row = (o: SalesOrder) => {
    const key = customerKey(o.customer)
    let r = rows.get(key)
    if (!r) { r = { key, name: names.get(key) ?? o.customer.trim(), orders: 0, boxes: 0, prevOrders: 0, prevBoxes: 0 }; rows.set(key, r) }
    return r
  }
  for (const o of current) { const r = row(o); r.orders += 1; r.boxes += boxesOf(o) }
  for (const o of previous) { const r = row(o); r.prevOrders += 1; r.prevBoxes += boxesOf(o) }
  return [...rows.values()].sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name))
}

/** The clients who ordered in the current period, in the same order. */
export const activeClients = (rows: ClientTotal[]): ClientTotal[] => rows.filter((r) => r.orders > 0)

// ---------------------------------------------------------------------------
// Words shared by the titles
// ---------------------------------------------------------------------------

const boxes = (n: number) => countNoun(n, 'box', 'boxes')
const signed = (n: number) => `${n > 0 ? '+' : '−'}${formatCount(Math.abs(n))}`
const share = (part: number, whole: number) => (whole > 0 ? formatPct((part / whole) * 100) : '0%')

/** "Odour Neutraliser in 5L" — the product and size filter in words, or '' with neither set. */
export function filterWords(product: string | null, size: string | null): string {
  if (product && size) return `${product} in ${size}`
  return product ?? size ?? ''
}

/** ", Odour Neutraliser in 5L only" — how a title names the product and size filter. */
export function scopeWords(product: string | null, size: string | null): string {
  const words = filterWords(product, size)
  return words ? `, ${words} only` : ''
}

// ---------------------------------------------------------------------------
// The headline's second sentence
// ---------------------------------------------------------------------------

/** A client's move counts as worth a sentence from this share of the period's boxes. */
export const MATERIAL_SHARE = 0.05

/**
 * A sentence about clients for the top of the page, chosen by rule:
 * the biggest mover when the move is material, otherwise how many ordered for
 * the first time, otherwise nothing. `comparable` is false when there is no full
 * earlier period; `fresh` is null when "first time" has no meaning for the range.
 * `span` names the period: "3 months", "month", "53 days".
 */
export function clientHeadline(rows: ClientTotal[], comparable: boolean, fresh: number | null, span: string): string | null {
  const active = activeClients(rows)
  if (active.length === 0) return null
  const total = active.reduce((n, r) => n + r.boxes, 0)
  if (comparable) {
    // The biggest move either way. A tie goes to the larger client now, then the name.
    const top = [...rows].sort((a, b) =>
      Math.abs(b.boxes - b.prevBoxes) - Math.abs(a.boxes - a.prevBoxes) || b.boxes - a.boxes || a.name.localeCompare(b.name))[0]
    const diff = top.boxes - top.prevBoxes
    if (total > 0 && diff !== 0 && Math.abs(diff) >= MATERIAL_SHARE * total) {
      return `${top.name} ordered ${formatCount(Math.abs(diff))} ${diff > 0 ? 'more' : 'fewer'} ${Math.abs(diff) === 1 ? 'box' : 'boxes'} `
        + `than in the ${span} before (${formatCount(top.prevBoxes)} then, ${formatCount(top.boxes)} now).`
    }
  }
  if (fresh !== null && fresh > 0) return `${countNoun(fresh, 'client')} ordered for the first time.`
  return null
}

// ---------------------------------------------------------------------------
// Concentration
// ---------------------------------------------------------------------------

export const TOP_CLIENTS = 5
export const NEXT_CLIENTS = 15

export type ConcentrationGroup = { id: 'top' | 'next' | 'rest'; clients: number; boxes: number; share: number }
export type Concentration = { boxes: number; clients: number; groups: ConcentrationGroup[]; top: ClientTotal[] }

/** How much of the period's boxes the top 5 clients, the next 15 and everyone else ordered. */
export function concentration(rows: ClientTotal[]): Concentration {
  const active = activeClients(rows)
  const total = active.reduce((n, r) => n + r.boxes, 0)
  const cut = (id: ConcentrationGroup['id'], from: number, to: number): ConcentrationGroup => {
    const part = active.slice(from, to)
    const sum = part.reduce((n, r) => n + r.boxes, 0)
    return { id, clients: part.length, boxes: sum, share: total > 0 ? sum / total : 0 }
  }
  return {
    boxes: total, clients: active.length, top: active.slice(0, TOP_CLIENTS),
    groups: [cut('top', 0, TOP_CLIENTS), cut('next', TOP_CLIENTS, TOP_CLIENTS + NEXT_CLIENTS), cut('rest', TOP_CLIENTS + NEXT_CLIENTS, active.length)],
  }
}

/**
 * A part of a whole to one decimal ("61.7%", "100%"), so the three parts of the
 * bar add up on screen. Whole percentages can round to 101.
 */
export const formatShare = (part: number): string => `${(part * 100).toFixed(1).replace(/\.0$/, '')}%`

export function concentrationTitle(c: Concentration, scope: string, selected: ClientTotal | null): string {
  if (c.boxes === 0) return `No boxes ordered${scope}`
  const top = c.groups[0]
  const lead = c.clients <= TOP_CLIENTS
    ? `${countNoun(c.clients, 'client')} ordered all ${boxes(c.boxes)}`
    : `The top ${TOP_CLIENTS} clients ordered ${formatPct(top.share * 100)} of boxes`
  const chosen = selected === null ? ''
    : selected.orders > 0 ? `; ${selected.name} ordered ${share(selected.boxes, c.boxes)}` : `; ${selected.name} did not order`
  return `${lead}${scope}${chosen}`
}

// ---------------------------------------------------------------------------
// Who changed
// ---------------------------------------------------------------------------

export const CHANGE_ROWS = 15

/**
 * The clients whose boxes moved most against the previous period, either way,
 * ordered from the biggest rise down to the biggest fall. `moved` is how many
 * clients changed at all, for the "15 of 158" line.
 */
export function biggestChanges(rows: ClientTotal[], limit = CHANGE_ROWS): { rows: ClientTotal[]; moved: number } {
  const moved = rows.filter((r) => r.boxes !== r.prevBoxes)
  const top = [...moved]
    .sort((a, b) => Math.abs(b.boxes - b.prevBoxes) - Math.abs(a.boxes - a.prevBoxes) || b.boxes - a.boxes || a.name.localeCompare(b.name))
    .slice(0, limit)
    .sort((a, b) => (b.boxes - b.prevBoxes) - (a.boxes - a.prevBoxes) || a.name.localeCompare(b.name))
  return { rows: top, moved: moved.length }
}

export function changesTitle(rows: ClientTotal[], scope: string, selected: ClientTotal | null, span: string): string {
  if (rows.length === 0) return `No client's boxes changed against the ${span} before${scope}`
  const rise = rows[0].boxes > rows[0].prevBoxes ? rows[0] : null
  const last = rows[rows.length - 1]
  const fall = last.boxes < last.prevBoxes ? last : null
  const lead = [
    rise && `${rise.name} rose most (${signed(rise.boxes - rise.prevBoxes)} boxes)`,
    fall && `${fall.name} fell most (${signed(fall.boxes - fall.prevBoxes)})`,
  ].filter(Boolean).join('; ')
  const named = selected !== null && (selected.key === rise?.key || selected.key === fall?.key)
  const chosen = selected === null || named ? ''
    : `; ${selected.name} went from ${formatCount(selected.prevBoxes)} to ${formatCount(selected.boxes)}`
  return `${lead}${scope}${chosen}`
}

// ---------------------------------------------------------------------------
// Ordering rhythm
// ---------------------------------------------------------------------------

export const RHYTHM_ROWS = 20
export const MIX_PRODUCTS = 12

export type HeatRow = { key: string; name: string; boxes: number; cells: number[]; orders: number[] }

/** Boxes (and orders) each client placed in each bucket. An order-free bucket stays 0. */
export function rhythmRows(current: SalesOrder[], buckets: Bucket[], clients: ClientTotal[]): HeatRow[] {
  const rows = new Map<string, HeatRow>(clients.map((c) => [c.key, {
    key: c.key, name: c.name, boxes: c.boxes, cells: buckets.map(() => 0), orders: buckets.map(() => 0),
  }]))
  for (const o of current) {
    const row = rows.get(customerKey(o.customer))
    if (!row) continue
    const i = buckets.findIndex((b) => o.placed_on >= b.from && o.placed_on <= b.to)
    if (i < 0) continue
    row.cells[i] += boxesOf(o)
    row.orders[i] += 1
  }
  return [...rows.values()]
}

export type MixProduct = { key: string; name: string; boxes: number }

/** The best-selling products of the period, for the heat map's columns. */
export function mixProducts(current: SalesOrder[], limit = MIX_PRODUCTS): MixProduct[] {
  const rows = new Map<string, MixProduct>()
  for (const o of current) for (const l of o.lines) {
    if (l.is_empty) continue
    const key = productKey(l)
    let r = rows.get(key)
    if (!r) { r = { key, name: l.product_name, boxes: 0 }; rows.set(key, r) }
    r.boxes += l.qty
  }
  return [...rows.values()].filter((r) => r.boxes > 0).sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name)).slice(0, limit)
}

/**
 * Each client's boxes split over the given products, as a share of that client's
 * own boxes (0 to 1), so a small client and a large one can be read side by side.
 * `orders` carries the boxes behind each share.
 */
export function mixRows(current: SalesOrder[], products: MixProduct[], clients: ClientTotal[]): HeatRow[] {
  const column = new Map(products.map((p, i) => [p.key, i]))
  const rows = new Map<string, HeatRow>(clients.map((c) => [c.key, {
    key: c.key, name: c.name, boxes: c.boxes, cells: products.map(() => 0), orders: products.map(() => 0),
  }]))
  for (const o of current) {
    const row = rows.get(customerKey(o.customer))
    if (!row) continue
    for (const l of o.lines) {
      if (l.is_empty) continue
      const i = column.get(productKey(l))
      if (i !== undefined) row.orders[i] += l.qty
    }
  }
  for (const row of rows.values()) row.cells = row.orders.map((n) => (row.boxes > 0 ? n / row.boxes : 0))
  return [...rows.values()]
}

/** Shares are classed on fixed breaks so the key reads the same under every filter. */
export const SHARE_BREAKS = [0.1, 0.25, 0.5]

const tidy = (x: number): number => {
  if (x <= 10) return Math.ceil(x)
  if (x <= 100) return Math.round(x / 5) * 5
  if (x <= 1000) return Math.round(x / 50) * 50
  return Math.round(x / 500) * 500
}

/**
 * Three break points that split the filled cells into four classes of roughly
 * equal size, rounded to tidy numbers and kept strictly rising. Boxes per week
 * are very uneven, so equal steps would leave almost every cell in the palest class.
 */
export function heatBreaks(values: number[]): number[] {
  const filled = values.filter((v) => v > 0).sort((a, b) => a - b)
  if (filled.length === 0) return [2, 3, 4]
  const at = (q: number) => filled[Math.min(filled.length - 1, Math.floor(q * filled.length))]
  const out: number[] = []
  for (const q of [0.25, 0.5, 0.75]) {
    const floor = out.length > 0 ? out[out.length - 1] + 1 : 2
    out.push(Math.max(floor, tidy(at(q))))
  }
  return out
}

/** 0 for an empty cell, otherwise the class 1 (least) to 4 (most). */
export function heatClass(value: number, breaks: number[]): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0) return 0
  if (value < breaks[0]) return 1
  if (value < breaks[1]) return 2
  if (value < breaks[2]) return 3
  return 4
}

/**
 * The class of a share (0 to 1) of a client's boxes. Judged on the whole
 * percentage the page prints for the cell, so a cell that reads "25%" is drawn
 * in the "25–49%" step and never in "10–24%" because it was really 24.6%.
 * Any share above nothing is at least class 1: "<1%" is still an order.
 */
export function shareClass(share: number, breaks: number[] = SHARE_BREAKS): 0 | 1 | 2 | 3 | 4 {
  if (share <= 0) return 0
  const pct = Math.round(share * 100)
  if (pct < Math.round(breaks[0] * 100)) return 1
  if (pct < Math.round(breaks[1] * 100)) return 2
  if (pct < Math.round(breaks[2] * 100)) return 3
  return 4
}

/** The four ranges of a key, in words: "1–4", "5–14", "15–39", "40 or more". */
export function heatKey(breaks: number[], asShare: boolean): string[] {
  if (asShare) {
    const pct = breaks.map((b) => Math.round(b * 100))
    return [`under ${pct[0]}%`, `${pct[0]}–${pct[1] - 1}%`, `${pct[1]}–${pct[2] - 1}%`, `${pct[2]}% or more`]
  }
  const range = (a: number, b: number) => (a === b ? formatCount(a) : `${formatCount(a)}–${formatCount(b)}`)
  return [range(1, breaks[0] - 1), range(breaks[0], breaks[1] - 1), range(breaks[1], breaks[2] - 1), `${formatCount(breaks[2])} or more`]
}

/** What one column of the heat map covers. Three months are read in 7-day blocks, which are not calendar weeks. */
const GRAIN_WORDS: Record<Grain, string> = { day: 'days', week: 'seven-day blocks', month: 'calendar months' }

export function rhythmTitle(rows: HeatRow[], grain: Grain, scope: string, selected: { key: string; name: string } | null): string {
  if (rows.length === 0) return `No client ordered${scope}`
  const slots = rows[0].cells.length
  const unit = GRAIN_WORDS[grain]
  const filled = (r: HeatRow) => r.orders.filter((n) => n > 0).length
  const mine = selected ? rows.find((r) => r.key === selected.key) : undefined
  if (mine) return `${mine.name} ordered in ${formatCount(filled(mine))} of ${formatCount(slots)} ${unit}${scope}`
  const steady = rows.filter((r) => filled(r) * 2 > slots).length
  const lead = rows.length === 1
    ? `${rows[0].name} ordered in ${formatCount(filled(rows[0]))} of ${formatCount(slots)} ${unit}`
    : `${formatCount(steady)} of the top ${formatCount(rows.length)} clients ordered in more than half of the ${formatCount(slots)} ${unit}`
  return `${lead}${scope}${selected ? `; ${selected.name} is not among them` : ''}`
}

export function mixTitle(rows: HeatRow[], products: MixProduct[], scope: string, selected: { key: string; name: string } | null): string {
  if (rows.length === 0 || products.length === 0) return `No boxes ordered${scope}`
  const lead = (r: HeatRow) => r.cells.indexOf(Math.max(...r.cells))
  const mine = selected ? rows.find((r) => r.key === selected.key) : undefined
  if (mine) {
    const i = lead(mine)
    return mine.cells[i] > 0
      ? `${formatPct(mine.cells[i] * 100)} of ${mine.name}'s boxes are ${products[i].name}${scope}`
      : `${mine.name} ordered none of the top ${formatCount(products.length)} products${scope}`
  }
  const counts = products.map(() => 0)
  for (const r of rows) if (Math.max(...r.cells) > 0) counts[lead(r)] += 1
  const best = counts.indexOf(Math.max(...counts))
  const text = `${products[best].name} is the biggest line for ${formatCount(counts[best])} of the top ${formatCount(rows.length)} clients`
  return `${text}${scope}${selected ? `; ${selected.name} is not among them` : ''}`
}

// ---------------------------------------------------------------------------
// Order pattern
// ---------------------------------------------------------------------------

export type PatternPoint = { key: string; name: string; orders: number; boxes: number; perOrder: number }

/** One point per client in the period: how often they ordered and how much each time. */
export const orderPattern = (rows: ClientTotal[]): PatternPoint[] =>
  activeClients(rows).map((r) => ({ key: r.key, name: r.name, orders: r.orders, boxes: r.boxes, perOrder: r.boxes / r.orders }))

export function patternTitle(points: PatternPoint[], scope: string, selected: { key: string; name: string } | null): string {
  if (points.length === 0) return `No client ordered${scope}`
  const say = (p: PatternPoint) => `${countNoun(p.orders, 'order')} of ${formatRatio(p.perOrder)} boxes`
  const mine = selected ? points.find((p) => p.key === selected.key) : undefined
  const chosen = mine ? `; ${mine.name} placed ${say(mine)}` : selected ? `; ${selected.name} did not order` : ''
  if (points.length === 1) return `${points[0].name} placed ${say(points[0])}${scope}${mine ? '' : chosen}`
  const orders = median(points.map((p) => p.orders))!
  const per = median(points.map((p) => p.perOrder))!
  return `The typical client placed ${countNoun(Math.round(orders), 'order')} of about ${formatCount(per)} boxes${scope}${chosen}`
}

// ---------------------------------------------------------------------------
// Rhythm over the whole history, and who is due
// ---------------------------------------------------------------------------

export type Rhythm = {
  key: string; name: string
  orders: number
  first: string; last: string
  /** The middle gap, in days, between consecutive ordering days. Null with fewer than two such days. */
  usualGap: number | null
  daysSince: number
  /** The middle value of boxes per order. */
  usualBoxes: number
}

/** Every client's ordering habit, from all orders on record. `today` is a Melbourne calendar day. */
export function clientRhythms(orders: SalesOrder[], today: string, names: Map<string, string>): Map<string, Rhythm> {
  const byClient = new Map<string, SalesOrder[]>()
  for (const o of orders) {
    const key = customerKey(o.customer)
    const mine = byClient.get(key)
    if (mine) mine.push(o); else byClient.set(key, [o])
  }
  const out = new Map<string, Rhythm>()
  for (const [key, mine] of byClient) {
    // Two orders on one day are one ordering day: the gap between them is not a habit.
    const days = [...new Set(mine.map((o) => o.placed_on))].sort()
    const gaps = days.slice(1).map((d, i) => dayNumber(d) - dayNumber(days[i]))
    const last = days[days.length - 1]
    out.set(key, {
      key, name: names.get(key) ?? mine[0].customer.trim(), orders: mine.length,
      first: days[0], last, usualGap: median(gaps), daysSince: dayNumber(today) - dayNumber(last),
      usualBoxes: median(mine.map(boxesOf))!,
    })
  }
  return out
}

export const DUE_MIN_ORDERS = 3
export const DUE_FACTOR = 1.5

export type DueRow = Rhythm & { usualGap: number; ratio: number }

/**
 * Clients with enough history to have a habit whose silence has outlasted it:
 * 3 or more orders, and more than 1.5 times their usual gap since the last one.
 * Furthest past the usual gap first.
 */
export function dueForReorder(rhythms: Map<string, Rhythm>): DueRow[] {
  const rows: DueRow[] = []
  for (const r of rhythms.values()) {
    if (r.orders < DUE_MIN_ORDERS || r.usualGap === null || r.usualGap <= 0) continue
    if (r.daysSince > DUE_FACTOR * r.usualGap) rows.push({ ...r, usualGap: r.usualGap, ratio: r.daysSince / r.usualGap })
  }
  return rows.sort((a, b) => b.ratio - a.ratio || b.daysSince - a.daysSince || a.name.localeCompare(b.name))
}

export function dueTitle(rows: DueRow[], selected: { key: string; name: string } | null): string {
  if (rows.length === 0) return 'No client is past its usual gap between orders'
  const top = rows[0]
  const lead = `${countNoun(rows.length, 'client is', 'clients are')} overdue; ${top.name} last ordered ${formatCount(top.daysSince)} days ago against a usual ${formatCount(top.usualGap)}`
  if (selected === null || selected.key === top.key) return lead
  const mine = rows.find((r) => r.key === selected.key)
  return mine
    ? `${lead}; ${mine.name} is at ${formatCount(mine.daysSince)} against ${formatCount(mine.usualGap)}`
    : `${lead}; ${selected.name} is not overdue`
}

// ---------------------------------------------------------------------------
// One client
// ---------------------------------------------------------------------------

export const BASKET_ROWS = 8

export type BasketRow = { key: string; product_id: string | null; name: string; boxes: number }
export type TimelineMark = { id: string; placed_on: string; boxes: number; status: SalesStatus }
export type ClientDetail = {
  key: string
  orders: number; boxes: number; prevOrders: number; prevBoxes: number
  /** Products by boxes, largest first. */
  basket: BasketRow[]
  /** Sizes in catalogue order, only those ordered. */
  sizes: { size: string; boxes: number }[]
  /** Ordered in the previous period and not in this one, and the other way round. */
  dropped: string[]; added: string[]
  timeline: TimelineMark[]
}

/** Everything the detail pane says about one client for the period on show. */
export function clientDetail(key: string, current: SalesOrder[], previous: SalesOrder[], sizes: string[]): ClientDetail {
  const mine = current.filter((o) => customerKey(o.customer) === key)
  const before = previous.filter((o) => customerKey(o.customer) === key)
  const basket = new Map<string, BasketRow>()
  const bySize = new Map<string, number>()
  for (const o of mine) for (const l of o.lines) {
    if (l.is_empty) continue
    const k = productKey(l)
    let row = basket.get(k)
    if (!row) { row = { key: k, product_id: l.product_id, name: l.product_name, boxes: 0 }; basket.set(k, row) }
    row.boxes += l.qty
    const size = sizeOf(l, sizes)
    bySize.set(size, (bySize.get(size) ?? 0) + l.qty)
  }
  const then = new Map<string, string>()
  for (const o of before) for (const l of o.lines) if (!l.is_empty && l.qty > 0) then.set(productKey(l), l.product_name)
  const now = new Map([...basket.values()].filter((r) => r.boxes > 0).map((r) => [r.key, r.name]))
  const only = (a: Map<string, string>, b: Map<string, string>) =>
    [...a].filter(([k]) => !b.has(k)).map(([, name]) => name).sort((x, y) => x.localeCompare(y))
  return {
    key,
    orders: mine.length, boxes: mine.reduce((n, o) => n + boxesOf(o), 0),
    prevOrders: before.length, prevBoxes: before.reduce((n, o) => n + boxesOf(o), 0),
    basket: [...basket.values()].filter((r) => r.boxes > 0).sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name)),
    sizes: [...sizes, ...[...bySize.keys()].filter((s) => !sizes.includes(s))]
      .filter((s) => (bySize.get(s) ?? 0) > 0).map((size) => ({ size, boxes: bySize.get(size)! })),
    dropped: only(then, now), added: only(now, then),
    timeline: mine.map((o) => ({ id: o.id, placed_on: o.placed_on, boxes: boxesOf(o), status: o.status }))
      .sort((a, b) => a.placed_on.localeCompare(b.placed_on) || a.id.localeCompare(b.id)),
  }
}

export type TimelineDay = { placed_on: string; boxes: number; orders: TimelineMark[] }

/**
 * A client's orders gathered by the day they were placed, oldest first. Two
 * orders on one day share one spot on a time axis: drawn one over the other the
 * smaller would vanish, so the timeline stacks them and needs the day's total.
 */
export function timelineDays(marks: TimelineMark[]): TimelineDay[] {
  const days: TimelineDay[] = []
  for (const m of [...marks].sort((a, b) => a.placed_on.localeCompare(b.placed_on) || a.id.localeCompare(b.id))) {
    const day = days[days.length - 1]
    if (day && day.placed_on === m.placed_on) { day.orders.push(m); day.boxes += m.boxes }
    else days.push({ placed_on: m.placed_on, boxes: m.boxes, orders: [m] })
  }
  return days
}

/** "5L 80%, 750ml 20%" — the size mix as a phrase. */
export const sizeMixWords = (d: ClientDetail): string => {
  // Parts of the client's own boxes, so the figures add up to 100.
  const shares = wholeShares(d.sizes.map((s) => s.boxes), d.boxes)
  return d.sizes.map((s, i) => `${s.size} ${shareWords(shares[i], s.boxes)}`).join(', ')
}

// ---------------------------------------------------------------------------
// Orders table
// ---------------------------------------------------------------------------

export type OrderRow = {
  id: string; key: string; placed_on: string; client: string; invoice: string | null; status: SalesStatus
  lines: number; boxes: number; empties: number
}

export const STATUS_WORDS: Record<SalesStatus, string> = { sent: 'Sent', in_progress: 'In progress', wrapped: 'Wrapped', booked: 'Booked' }

/** One row per order. Empties are empty bottles on the order, counted apart from boxes. */
export const orderRows = (orders: SalesOrder[], names: Map<string, string>): OrderRow[] =>
  orders.map((o) => {
    const key = customerKey(o.customer)
    return {
      id: o.id, key, placed_on: o.placed_on, client: names.get(key) ?? o.customer.trim(), invoice: o.invoice, status: o.status,
      lines: o.lines.length, boxes: boxesOf(o), empties: o.lines.reduce((n, l) => n + (l.is_empty ? l.qty : 0), 0),
    }
  })
