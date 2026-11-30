/**
 * The demo's world, built fresh on every page load.
 *
 * Every name here is invented. No real customer, product, person or figure from
 * the production system appears anywhere in this repository.
 *
 * The generator is seeded from a fixed number, so the demo looks the same each
 * time rather than reshuffling under a visitor who reloads mid-sentence. Change
 * SEED to get a different world.
 */
import type {
  DemoDb, Order, OrderLine, Product, Shift, MfgRecord, User, ArchivedOrder, OrderFreight, Shipment, Consignment,
  ConsignmentLink, RebookWarning, StockCheck, ShipTo, Pallet,
} from './types'

const SEED = 20260803

/** Mulberry32 — small, fast, and repeatable, which is the point. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Re-seeded at the top of every buildWorld(), so rebuilding really does give
// back the same world. Held at module scope only so the helpers below can read
// it without being threaded through every function.
let R = rng(SEED)
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(R() * xs.length)]
const int = (lo: number, hi: number) => lo + Math.floor(R() * (hi - lo + 1))
const chance = (p: number) => R() < p

let idSeq = 0
const id = (prefix: string) => `${prefix}-${(++idSeq).toString(36).padStart(5, '0')}`

// ------------------------------------------------------------------- calendar
const DAY = 86_400_000
export const melbourneToday = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()
/** 09:00 on the next working day in Melbourne, as the freight form writes it. */
const nextWorkdayAt9 = (): string => {
  let d = addDays(melbourneToday(), 1)
  while (dow(d) === 0 || dow(d) === 6) d = addDays(d, 1)
  return `${d}T09:00`
}
/** A time during that Melbourne working day (never later than now), as a timestamp. */
const runAt = (day: string): string => {
  const t = Date.parse(`${day}T${String(int(7, 16)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00+11:00`)
  return new Date(Math.min(t, Date.now() - int(5, 90) * 60_000)).toISOString()
}
/** What a box of each size weighs, as the sizes table has it. */
const BOX_KG: Record<string, number> = { '500ml': 5, '750ml': 7, '1L': 9, '5L': 15, '10L': 10, '20L': 20 }

// ------------------------------------------------------------------ catalogue
// A plausible cleaning-chemicals range. Invented, but shaped like a real one:
// a few products in every size, some only in bulk, a couple of 1L-only lines.
const BOTTLE = ['750ml', '5L', '10L', '20L']
const DRUM_ONLY = ['5L', '10L', '20L']
const CATALOGUE: ReadonlyArray<readonly [string, string, readonly string[]]> = [
  ['Citrus Degreaser', '#22c55e', BOTTLE],
  ['Neutral Floor Wash', '#0ea5e9', ['1L', '5L', '10L', '20L']],
  ['Washroom Descaler', '#f59e0b', DRUM_ONLY],
  ['Carpet Extraction', '#a855f7', ['750ml', '5L']],
  ['Glass & Mirror', '#7b8184', ['750ml', '5L']],
  ['Heavy Duty Solvent', '#ef4444', DRUM_ONLY],
  ['Odour Neutraliser', '#14b8a6', BOTTLE],
  ['Oven & Grill', '#f97316', ['5L', '10L', '20L']],
  ['Toilet Bowl Gel', '#3b82f6', BOTTLE],
  ['Urinal Blocks Fluid', '#84cc16', ['5L', '20L']],
  ['Bin & Chute Wash', '#64748b', ['5L', '20L']],
  ['Stainless Polish', '#06b6d4', ['750ml', '5L']],
  ['Drain Digester', '#8b5cf6', ['1L', '5L']],
  ['Sanitiser Concentrate', '#10b981', ['1L', '5L', '10L']],
  ['Pre-Spray Booster', '#eab308', ['1L']],
  ['Hard Surface Primer', '#d946ef', ['1L']],
]

// The sister company: no sizes, no stock, no orders — just what was made.
const SISTER = [
  'Laundry Booster', 'Stain Lifter', 'Fabric Refresh', 'Wool Wash',
  'Delicates Soak', 'Whites Reviver',
]

const CUSTOMERS = [
  'Harbourline Cleaning Supplies', 'Redgum Facility Services', 'PACIFIC JANITORIAL PTY LTD',
  'Westbrook Hygiene', 'Cloverfield Contract Cleaning', 'NORTHSIDE SANITARY CO',
  'Ellery & Sons Wholesale', 'Bright Harbour Group', 'Tanner Facilities Management',
  'Kingsmere Supply Partners', 'Vale Street Distributors', 'ORCHARD CLEAN GROUP',
  'Lantern Bay Services', 'Fitzroy Trade Supplies', 'Cobblestone Maintenance',
  'Grange Road Wholesalers', 'Silverwater Hygiene Co', 'Marlow Contract Services',
]

/** Where each customer takes delivery. Invented streets in real industrial suburbs. */
const DEPOTS: Record<string, ShipTo> = {
  'Harbourline Cleaning Supplies': { name: 'Harbourline Cleaning Supplies', street: '14 Quay Rd', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' },
  'Redgum Facility Services': { name: 'Redgum Facility Services', street: '3/27 Ironbark Cres', suburb: 'WETHERILL PARK', state: 'NSW', postcode: '2164' },
  'PACIFIC JANITORIAL PTY LTD': { name: 'Pacific Janitorial', street: '88 Tradewinds Dr', suburb: 'EAGLE FARM', state: 'QLD', postcode: '4009' },
  'Westbrook Hygiene': { name: 'Westbrook Hygiene', street: '5 Kiln St', suburb: 'BRAESIDE', state: 'VIC', postcode: '3195' },
  'Cloverfield Contract Cleaning': { name: 'Cloverfield Contract Cleaning', street: '41 Saltbush Ave', suburb: 'WINGFIELD', state: 'SA', postcode: '5013' },
  'NORTHSIDE SANITARY CO': { name: 'Northside Sanitary Co', street: '9 Foundry Ln', suburb: 'THOMASTOWN', state: 'VIC', postcode: '3074' },
  'Ellery & Sons Wholesale': { name: 'Ellery & Sons Wholesale', street: '12 Lantern St', suburb: 'SMITHFIELD', state: 'NSW', postcode: '2164' },
  'Bright Harbour Group': { name: 'Bright Harbour Group', street: '200 Wharf Rd', suburb: 'ALEXANDRIA', state: 'NSW', postcode: '2015' },
  'Tanner Facilities Management': { name: 'Tanner Facilities', street: '7 Tannery Way', suburb: 'LAVERTON NORTH', state: 'VIC', postcode: '3026' },
  'Kingsmere Supply Partners': { name: 'Kingsmere Supply Partners', street: '61 Regent Pde', suburb: 'ACACIA RIDGE', state: 'QLD', postcode: '4110' },
  'Vale Street Distributors': { name: 'Vale Street Distributors', street: '2 Vale St', suburb: 'GEELONG', state: 'VIC', postcode: '3220' },
  'ORCHARD CLEAN GROUP': { name: 'Orchard Clean Group', street: '15 Pippin Rd', suburb: 'MOONAH', state: 'TAS', postcode: '7009' },
  'Lantern Bay Services': { name: 'Lantern Bay Services', street: '33 Beacon St', suburb: 'NEWCASTLE', state: 'NSW', postcode: '2300' },
  'Fitzroy Trade Supplies': { name: 'Fitzroy Trade Supplies', street: '120 Smith Rd', suburb: 'BOX HILL NORTH', state: 'VIC', postcode: '3129' },
  'Cobblestone Maintenance': { name: 'Cobblestone Maintenance', street: '4 Flagstone Ct', suburb: 'FYSHWICK', state: 'ACT', postcode: '2609' },
  'Grange Road Wholesalers': { name: 'Grange Road Wholesalers', street: '77 Grange Rd', suburb: 'ELIZABETH PARK', state: 'SA', postcode: '5113' },
  'Silverwater Hygiene Co': { name: 'Silverwater Hygiene Co', street: '10 Riverside Pl', suburb: 'WELSHPOOL', state: 'WA', postcode: '6106' },
  'Marlow Contract Services': { name: 'Marlow Contract Services', street: '6 Marlow Ct', suburb: 'BALLARAT', state: 'VIC', postcode: '3350' },
}

/** Fresh columns on an order the seed builds; each order below sets what differs. */
const FRESH = {
  wrapped_at: null, wrapped_by: null, sent_at: null, no_pallet: false, ship_to: null, purchase_order: null,
  booked_at: null, freight_company: null, carrier: null, booked_via: null, auto_book_off: false,
} as const

const NOTES = [
  '', '', '', '',
  'Comments: SEND INDIVIDUALLY — do not palletise',
  'Handwritten: call before delivery',
  'Special instructions: barcodes required on all 10L and 20L drums',
  'Handwritten: leave at rear roller door',
  'Comments: split across two pallets if over 400kg',
  'Handwritten: PO number must appear on the invoice',
]

const PEOPLE: ReadonlyArray<readonly [string, 'employee' | 'admin' | 'owner']> = [
  ['Alex Moreau', 'owner'],
  ['Priya Raman', 'admin'],
  ['Dan Okafor', 'admin'],
  ['Sam Whitlock', 'employee'],
  ['Nina Castellan', 'employee'],
  ['Joe Brennan', 'employee'],
]

export const DEMO_PIN = '1234'

// ------------------------------------------------------------------- assembly
export function buildWorld(): DemoDb {
  R = rng(SEED)
  idSeq = 0
  const today = melbourneToday()

  const users: User[] = PEOPLE.map(([name, role], i) => ({
    id: id('usr'),
    name,
    role,
    active: true,
    // Everyone's PIN is 1234 except that PINs must be unique, so the rest get
    // sequential ones. The sign-in screen tells visitors to use 1234.
    pin: i === 0 ? DEMO_PIN : String(2000 + i),
    show_in_timesheets: true,
    // The office hears about every wrap; the floor does not need to.
    wrapped_alerts: role !== 'employee',
    created_at: new Date(Date.now() - 400 * DAY).toISOString(),
  }))

  const products: Product[] = [
    ...CATALOGUE.map(([name, colour, sizes]) => ({
      id: id('prd'), name, colour_hex: colour, company: 'KC' as const,
      active: true, sizes: [...sizes],
      created_at: new Date(Date.now() - 380 * DAY).toISOString(),
    })),
    ...SISTER.map((name) => ({
      id: id('prd'), name, colour_hex: '#12a47c', company: 'KH' as const,
      active: true, sizes: [] as string[],
      created_at: new Date(Date.now() - 300 * DAY).toISOString(),
    })),
  ]
  const ew = products.filter((p) => p.company === 'KC')
  const em = products.filter((p) => p.company === 'KH')

  // ------------------------------------------------------------------- stock
  // Deliberately uneven: plenty of the fast movers, nothing at all of a few, so
  // the To manufacture page has something real to show.
  const stock = new Map<string, number>()
  for (const p of ew) {
    for (const size of p.sizes) {
      if (chance(0.12)) continue // out of stock entirely
      const bulk = size === '10L' || size === '20L'
      stock.set(`${p.id}|${size}`, bulk ? int(0, 14) : int(0, 60))
    }
  }

  const take = (pid: string, size: string, want: number): number => {
    const key = `${pid}|${size}`
    const have = stock.get(key) ?? 0
    const got = Math.min(have, want)
    stock.set(key, have - got)
    return got
  }

  const lineFor = (orderId: string, allocate: boolean): OrderLine => {
    const p = pick(ew)
    const size = pick(p.sizes)
    const qty = size === '20L' || size === '10L' ? int(1, 6) : int(1, 12)
    const empty = chance(0.06)
    return {
      id: id('lin'), order_id: orderId, product_id: p.id, size_code: size,
      qty_needed: qty,
      qty_allocated: empty ? qty : allocate ? take(p.id, size, qty) : 0,
      is_empty: empty,
    }
  }

  const makeLines = (orderId: string, n: number, allocate: boolean): OrderLine[] => {
    const seen = new Set<string>()
    const out: OrderLine[] = []
    for (let i = 0; i < n; i++) {
      const l = lineFor(orderId, allocate)
      const key = `${l.product_id}|${l.size_code}|${l.is_empty}`
      if (seen.has(key)) continue // the real schema forbids duplicate lines
      seen.add(key)
      out.push(l)
    }
    return out
  }

  // ------------------------------------------------------------- live orders
  const orders: Order[] = []
  const lines: OrderLine[] = []
  let invoice = 41_200

  const owner = users[0], admin = users[1], floor = users[3]
  const po = () => (chance(0.6) ? `PO-${int(10_000, 99_999)}` : null)
  const at = (daysAgo: number, hour: number) => new Date(Date.now() - daysAgo * DAY + (hour - 12) * 3_600_000).toISOString()
  const full = (ls: OrderLine[]) => { for (const l of ls) l.qty_allocated = l.qty_needed; return ls }
  const goodsKg = (ls: OrderLine[]) => ls.reduce((s, l) => s + (l.is_empty ? 0 : l.qty_needed * (BOX_KG[l.size_code] ?? 10)), 0)
  const palletsFor = (ls: OrderLine[], sized = true): Pallet[] => {
    const kg = goodsKg(ls)
    const n = Math.max(1, Math.ceil(kg / 450))
    return Array.from({ length: n }, (_, i) => sized
      ? { type: i === 0 && chance(0.5) ? 'chep' as const : 'plain' as const, length_cm: 120, width_cm: 100, height_cm: int(90, 160), pallet_kg: 25, weight_kg: Math.round(kg / n) + 25 }
      : { type: 'plain' as const })
  }
  const freight: OrderFreight[] = []
  const destOf = (name: string, id: number) => {
    const d = DEPOTS[name]
    return { source: 'address_book', broker1_location_id: id, name: d.name, street: d.street, suburb: d.suburb, state: d.state, postcode: d.postcode }
  }
  const customerIds = new Map(CUSTOMERS.map((c, i) => [c, 5_100 + i * 7]))
  const liveOrder = (o: Partial<Order> & { status: Order['status']; customer_name: string; created_at: string }, ls: OrderLine[]) => {
    orders.push({
      ...FRESH, id: ls[0]?.order_id ?? id('ord'), invoice_number: String(++invoice).padStart(8, '0'), allocate_on: true,
      notes: null, ship_to: DEPOTS[o.customer_name] ?? null, purchase_order: po(), ...o,
    })
    lines.push(...ls)
  }

  // Wrapped and waiting for freight: one measured and quoted, one measured but
  // not yet quoted, one still to measure, and one going as loose cartons.
  {
    const oid = id('ord'), ls = full(makeLines(oid, int(3, 6), true)), c = CUSTOMERS[1]
    liveOrder({ customer_name: c, status: 'wrapped', created_at: at(2, 9), wrapped_at: at(0, 10), wrapped_by: floor.id }, ls)
    freight.push({
      order_id: oid, destination: destOf(c, customerIds.get(c)!), pallets: palletsFor(ls), extras: ['tail_lift'],
      instructions: 'Forklift on site, rear dock', booking: { pickup_at: '', item_description: 'Cleaning products' }, broker1_draft: null, broker2_job: null,
    })
  }
  for (const [c, sized] of [[CUSTOMERS[4], true], [CUSTOMERS[8], false]] as const) {
    const oid = id('ord'), ls = full(makeLines(oid, int(2, 5), true))
    liveOrder({ customer_name: c, status: 'wrapped', created_at: at(3, 11), wrapped_at: at(0, 8), wrapped_by: floor.id }, ls)
    freight.push({ order_id: oid, destination: null, pallets: palletsFor(ls, sized), extras: [], instructions: null, booking: null, broker1_draft: null, broker2_job: null })
  }
  {
    const oid = id('ord'), ls = full(makeLines(oid, 2, true))
    liveOrder({ customer_name: CUSTOMERS[13], status: 'wrapped', no_pallet: true, created_at: at(1, 13), wrapped_at: at(0, 9), wrapped_by: users[4].id, notes: 'Comments: small order, loose cartons fine' }, ls)
  }

  // Booked and waiting on the truck: one the Freight broker 1 sync booked from
  // its draft, one booked by hand with Freight broker 2, one our own driver is
  // taking (booked from the order's notes, no pallet).
  const consignments: Consignment[] = []
  const links: ConsignmentLink[] = []
  const ev = (keys: string[], kg: number, n: number) => ({
    keys, weight: 'agrees', expected_kg: kg, actual_kg: kg + int(-8, 8), pallets: 'agrees', order_pallets: n,
    consignment_pallets: n, destination: 'agrees', destination_from: 'ship_to', name: 'agrees',
  })
  let cid = 70_011_300
  const consignment = (o: Order, ls: OrderLine[], extra: Partial<Consignment>): Consignment => {
    const d = DEPOTS[o.customer_name]
    const n = palletsFor(ls).length
    const c: Consignment = {
      carrier: 'broker1', carrier_id: (cid += 17), number: `MS${cid}`, carrier_consignment_id: null,
      ref1: o.customer_name.toUpperCase(), ref2: o.purchase_order ?? '', ref3: o.invoice_number ?? '',
      to_name: d.name.toUpperCase(), to_suburb: d.suburb, to_postcode: d.postcode, to_state: d.state,
      created_at_carrier: at(1, 15), status_id: 1, status_name: 'Booked', status_at: at(1, 15),
      left_at: null, delayed: false, cancelled: false, delivered: false,
      pallet_count: n, weight_kg: goodsKg(ls) + 25 * n, pending_ids: [], is_test: false,
      carrier_name: 'Carrier A', state: 'matched', decision: { kind: 'none' }, ...extra,
    }
    consignments.push(c)
    return c
  }
  {
    const oid = id('ord'), ls = full(makeLines(oid, int(3, 6), true)), c = CUSTOMERS[0], draftId = 20_013_360
    liveOrder({ customer_name: c, status: 'booked', created_at: at(3, 10), wrapped_at: at(1, 11), wrapped_by: floor.id, booked_at: at(1, 15), freight_company: 'Freight broker 1', carrier: 'Carrier A', booked_via: 'sync' }, ls)
    freight.push({
      order_id: oid, destination: destOf(c, customerIds.get(c)!), pallets: palletsFor(ls), extras: [], instructions: null,
      booking: { pickup_at: nextWorkdayAt9() }, broker1_draft: { draft_id: draftId, number: `PC${draftId}`, courier: 'Carrier A', service: 'Road', created_at: at(1, 14) }, broker2_job: null,
    })
    const o = orders[orders.length - 1]
    const k = consignment(o, ls, { pending_ids: [draftId] })
    links.push({ carrier: 'broker1', carrier_id: k.carrier_id, order_ref: oid, kind: 'auto', applied: 'booked', evidence: ev(['draft', 'po'], goodsKg(ls), palletsFor(ls).length) })
  }
  {
    const oid = id('ord'), ls = full(makeLines(oid, int(2, 5), true)), c = CUSTOMERS[7]
    liveOrder({ customer_name: c, status: 'booked', created_at: at(4, 10), wrapped_at: at(2, 11), wrapped_by: floor.id, booked_at: at(1, 9), freight_company: 'Freight broker 2', carrier: 'Carrier D', booked_via: 'manual' }, ls)
    freight.push({
      order_id: oid, destination: destOf(c, customerIds.get(c)!), pallets: palletsFor(ls), extras: [], instructions: 'Call before delivery',
      booking: { pickup_at: nextWorkdayAt9() }, broker1_draft: null, broker2_job: { job_id: 6_100_107, courier: 'Carrier D', service: 'Pallet', created_at: at(1, 9) },
    })
  }
  {
    const oid = id('ord'), ls = full(makeLines(oid, 2, true))
    liveOrder({ customer_name: CUSTOMERS[17], status: 'booked', no_pallet: true, created_at: at(1, 9), wrapped_at: at(0, 9), wrapped_by: floor.id, booked_at: at(0, 9), freight_company: 'Our driver', booked_via: 'auto', notes: 'Handwritten: Joe taking this on Friday' }, ls)
  }

  // The working set: in progress, some short, which is what makes the app
  // interesting to poke at.
  for (let i = 0; i < 9; i++) {
    const oid = id('ord')
    const ls = makeLines(oid, int(2, 8), chance(0.75))
    liveOrder({ id: oid, customer_name: pick(CUSTOMERS), status: 'in_progress', notes: pick(NOTES) || null, created_at: new Date(Date.now() - int(0, 6) * DAY).toISOString() }, ls)
  }
  // One moved back from Booked: its old booking has to be cancelled with the broker.
  const rebookWarnings: RebookWarning[] = [{
    order_id: orders[orders.length - 1].id, freight_company: 'Freight broker 1', carrier: 'Carrier B', consignment: null,
    cleared_at: null, cleared_how: null,
  }]

  // A Freight broker 1 consignment the sync could not settle on its own: no
  // PO or invoice on it, but the weight, pallets and address all fit the
  // measured order above, so it is offered there with "It's this order".
  {
    const o = orders.find((x) => x.customer_name === CUSTOMERS[4] && x.status === 'wrapped')!
    const ls = lines.filter((l) => l.order_id === o.id)
    const n = palletsFor(ls).length
    consignment(o, ls, {
      ref1: CUSTOMERS[4].toUpperCase(), ref2: '', ref3: '', state: 'suggested', created_at_carrier: at(0, 7), status_at: at(0, 7),
      carrier_name: 'Carrier B', decision: { kind: 'mark', reason: 'suggest', action: 'book', candidates: [{ order_ref: o.id, evidence: ev([], goodsKg(ls), n) }] },
    })
  }
  // And one nobody has matched: booked straight on the broker's website.
  consignments.push({
    carrier: 'broker1', carrier_id: (cid += 17), number: `MS${cid}`, carrier_consignment_id: null,
    ref1: 'SAMPLES - TRADE SHOW', ref2: '', ref3: '', to_name: 'EXHIBITION CENTRE DOCK 4', to_suburb: 'ALEXANDRIA', to_postcode: '2015', to_state: 'NSW',
    created_at_carrier: at(0, 8), status_id: 1, status_name: 'Booked', status_at: at(0, 8), left_at: null, delayed: false, cancelled: false, delivered: false,
    pallet_count: 1, weight_kg: 140, pending_ids: [], is_test: false, carrier_name: 'Carrier G', state: 'unmatched', decision: { kind: 'unmatched' },
  })

  // ------------------------------------------------------------------ restock
  // Orders were filled greedily above, which leaves a line short exactly when
  // the shelf hit zero — so without this, every short line would have nothing
  // behind it and Quick allocate could never do anything. A delivery landing
  // after the orders were taken is both realistic and what makes the demo
  // worth pressing buttons in.
  for (const p of ew) {
    for (const size of p.sizes) {
      if (!chance(0.55)) continue
      const bulk = size === '10L' || size === '20L'
      const k = `${p.id}|${size}`
      stock.set(k, (stock.get(k) ?? 0) + (bulk ? int(1, 8) : int(2, 30)))
    }
  }

  // Part-cover roughly half the remaining shortfalls. To manufacture subtracts
  // stock from what is outstanding, so a product with none reads "0 in stock"
  // on every row — true, but it makes the page look like the shelf is bare.
  // Leaving some behind gives the mix a real warehouse has: a bit on hand, not
  // enough to fill the order.
  const shortByLine = lines.filter((l) => !l.is_empty && l.qty_allocated < l.qty_needed)
  for (const l of shortByLine) {
    if (!chance(0.5)) continue
    const gap = l.qty_needed - l.qty_allocated
    if (gap < 2) continue
    const k = `${l.product_id}|${l.size_code}`
    // Strictly less than the gap, or the line would no longer need making.
    stock.set(k, Math.min(stock.get(k) ?? 0, 0) + int(1, gap - 1))
  }

  // -------------------------------------------------------- archived history
  // Sent-out orders: fourteen months of trading for the Sales page. Each
  // customer has a rhythm — how often they order, how big, and a few products
  // they always come back for — so the charts show patterns, not noise. A
  // couple have drifted off lately and one is brand new, which is what the
  // "due a reorder" and "who changed" panels are for.
  const archive: ArchivedOrder[] = []
  let archiveInvoice = 38_000
  CUSTOMERS.forEach((customer, ci) => {
    const every = [6, 9, 14, 21, 30, 45][ci % 6] + int(-2, 2)
    const size = 0.6 + R() * 1.6
    const favourites = Array.from({ length: int(2, 4) }, () => pick(ew))
    const lapsed = ci === 5 || ci === 11            // stopped ordering a couple of months ago
    const newcomer = ci === 16                      // only started recently
    const growing = ci === 2 || ci === 9            // ordering more this quarter
    let d = newcomer ? int(40, 70) : 420 - int(0, every)
    while (d > 3) {
      if (!(lapsed && d < 75)) {
        const when = addDays(today, -d)
        const als: ArchivedOrder['lines'] = []
        const seen = new Set<string>()
        for (let j = 0, n = int(1, 5); j < n; j++) {
          const p = chance(0.75) ? pick(favourites) : pick(ew)
          const sz = pick(p.sizes)
          if (seen.has(`${p.id}|${sz}`)) continue
          seen.add(`${p.id}|${sz}`)
          const boost = growing && d < 90 ? 1.8 : 1
          const qty = Math.max(1, Math.round((sz === '20L' || sz === '10L' ? int(1, 4) : int(2, 12)) * size * boost))
          als.push({ product_id: p.id, product_name: p.name, size_code: sz, qty_needed: qty, qty_allocated: qty, is_empty: false })
        }
        if (chance(0.08)) {
          const p = pick(ew)
          als.push({ product_id: p.id, product_name: `${p.name} Empty`, size_code: '750ml', qty_needed: int(10, 40), qty_allocated: 0, is_empty: true })
        }
        archive.push({
          id: id('arc'), source_id: id('src'), customer_name: customer,
          invoice_number: String(++archiveInvoice).padStart(8, '0'), purchase_order: chance(0.5) ? `PO-${int(10_000, 99_999)}` : null,
          notes: pick(NOTES) || null, ordered_on: when, sent_at: `${addDays(when, int(1, 3))}T05:00:00Z`,
          origin: 'app', lines: als,
        })
      }
      d -= Math.max(2, every + int(-3, 3))
    }
  })
  archive.sort((a, b) => a.ordered_on.localeCompare(b.ordered_on))

  // ---------------------------------------------------- out for delivery
  // The last week's sent orders, as Out for delivery follows them: some the
  // sync has tracking for, picked up and on the road; one delivered yesterday;
  // one with another freight company and so no tracking at all.
  const shipments: Shipment[] = []
  const recent = archive.filter((a) => a.ordered_on >= addDays(today, -9)).slice(-6)
  const OUT = [
    { company: 'Freight broker 1', carrier: 'Carrier A', status: 'Picked Up', days: 1 },
    { company: 'Freight broker 1', carrier: 'Carrier B', status: 'In Transit', days: 2 },
    { company: 'Freight broker 1', carrier: 'Carrier G', status: 'Complete', days: 3 },
    { company: 'Freight broker 2', carrier: 'Carrier E', status: null, days: 2 },
    { company: 'Freight broker 3', carrier: 'Carrier C', status: null, days: 1 },
    { company: 'Freight broker 1', carrier: 'Carrier A', status: 'Picked Up', days: 0 },
  ]
  recent.forEach((a, i) => {
    const o = OUT[i % OUT.length]
    const sent = at(o.days, 14)
    const d = DEPOTS[a.customer_name]
    const kg = a.lines.reduce((s, l) => s + (l.is_empty ? 0 : l.qty_needed * (BOX_KG[l.size_code ?? ''] ?? 10)), 0)
    const delivered = o.status === 'Complete'
    let number: string | null = o.company === 'Freight broker 2' ? String(6_100_000 + i * 31) : null
    if (o.status) {
      cid += 17
      number = `MS${cid}`
      consignments.push({
        carrier: 'broker1', carrier_id: cid, number, carrier_consignment_id: `CN${cid}`,
        ref1: a.customer_name.toUpperCase(), ref2: a.purchase_order ?? '', ref3: a.invoice_number ?? '',
        to_name: d.name.toUpperCase(), to_suburb: d.suburb, to_postcode: d.postcode, to_state: d.state,
        created_at_carrier: at(o.days + 1, 15), status_id: delivered ? 7 : 5, status_name: o.status,
        status_at: delivered ? at(o.days - 1, 11) : at(o.days, 16), left_at: at(o.days, 15),
        delayed: false, cancelled: false, delivered, pallet_count: Math.max(1, Math.ceil(kg / 450)), weight_kg: kg + 25,
        pending_ids: [], is_test: false, carrier_name: o.carrier, state: 'matched', decision: { kind: 'none' },
      })
      links.push({ carrier: 'broker1', carrier_id: cid, order_ref: a.source_id, kind: 'auto', applied: 'sent', evidence: ev(['invoice'], kg, Math.max(1, Math.ceil(kg / 450))) })
    }
    shipments.push({
      source_id: a.source_id, customer_name: a.customer_name, invoice_number: a.invoice_number, no_pallet: false,
      freight_company: o.company, carrier: o.carrier, consignment: number,
      destination: { source: 'address_book', name: d.name, street: d.street, suburb: d.suburb, state: d.state, postcode: d.postcode },
      pallets: [{ type: 'plain', length_cm: 120, width_cm: 100, height_cm: 140, weight_kg: kg + 25 }],
      sent_at: sent, delivered_at: delivered ? at(o.days - 1, 11) : null, delivered_how: delivered ? 'tracking' : null,
    })
  })

  // The sync runs every few minutes in business hours; the last one was just now.
  const syncRuns = Array.from({ length: 6 }, (_, i) => ({ started_at: new Date(Date.now() - (i * 5 + 2) * 60_000).toISOString(), ok: true }))

  // Freight broker 1's address book: every customer's depot, plus a couple of one-offs.
  const addressBook = CUSTOMERS.map((c) => ({ id: customerIds.get(c)!, ...DEPOTS[c], contact: pick(['Receiving', 'Warehouse', 'Stores', 'Dock manager']), phone: `0${int(2, 8)} ${int(4000, 9999)} ${int(1000, 9999)}` }))
  addressBook.push({ id: 5_990, name: 'Exhibition Centre Dock 4', street: '1 Showground Rd', suburb: 'ALEXANDRIA', state: 'NSW', postcode: '2015', contact: 'Events', phone: '02 9000 1234' })
  const destinations = new Map<string, Record<string, unknown>>(
    CUSTOMERS.filter(() => chance(0.6)).map((c) => [c.trim().toLowerCase(), destOf(c, customerIds.get(c)!)]),
  )

  // ------------------------------------------------------ manufacturing runs
  const manufacturing: MfgRecord[] = []
  for (let d = 200; d >= 0; d--) {
    const day = addDays(today, -d)
    if (dow(day) === 0 || dow(day) === 6) continue // weekends off, mostly
    if (chance(0.15)) continue                      // and some quiet weekdays
    // Enough distinct product+size runs that a day's grid in Reports looks
    // like a day's work rather than a mostly-empty table.
    for (let k = 0, n = int(4, 9); k < n; k++) {
      const p = pick(ew)
      manufacturing.push({
        id: id('mfg'), company: 'KC', made_on: day, product_id: p.id,
        size_code: pick(p.sizes), quantity: int(2, 40), source: chance(0.15) ? 'wrap_inferred' : 'manual',
        actor: pick(users).id, created_at: runAt(day),
      })
    }
    if (chance(0.3)) {
      manufacturing.push({
        id: id('mfg'), company: 'KH', made_on: day, product_id: pick(em).id,
        size_code: null, quantity: int(1, 20), source: 'manual', actor: pick(users).id, created_at: runAt(day),
      })
    }
  }

  // ------------------------------------------------------------------ shifts
  // Nine months of timesheets, so Reports has something to export.
  const shifts: Shift[] = []
  for (const u of users) {
    for (let d = 270; d >= 0; d--) {
      const day = addDays(today, -d)
      const weekend = dow(day) === 0 || dow(day) === 6
      if (weekend && !chance(0.15)) continue
      if (!weekend && !chance(0.78)) continue
      const startH = int(7, 11)
      const startM = pick([0, 15, 30, 45])
      const hours = weekend ? int(3, 6) : int(6, 9)
      const endH = startH + hours
      if (endH > 20) continue
      shifts.push({
        id: id('shf'), user_id: u.id, work_date: day,
        time_in: `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}:00`,
        time_out: `${String(endH).padStart(2, '0')}:${String(startM).padStart(2, '0')}:00`,
        notes: chance(0.04) ? pick(['Left early - appointment', 'Covered the late pickup', 'Stocktake', 'Half day']) : null,
      })
    }
  }

  // ------------------------------------------------------------ stock check
  // Last week's check, finished: most rows counted right, two fixed.
  const shelf = ew.flatMap((p) => p.sizes.map((size) => ({ p, size })))
  const checkedAt = at(6, 10)
  const lastCheck: StockCheck = {
    id: id('chk'), started_by: admin.id, started_at: checkedAt, finished_by: admin.id, finished_at: at(6, 11),
    unchecked: shelf.slice(-3).map(({ p, size }) => ({ name: p.name, size })),
    items: shelf.slice(0, -3).map(({ p, size }, position) => {
      const qty = stock.get(`${p.id}|${size}`) ?? 0
      const fixed = position === 4 || position === 11
      return {
        product_id: p.id, size_code: size, position, result: fixed ? 'incorrect' as const : 'correct' as const,
        qty_seen: fixed ? qty + 3 : qty, qty_set: fixed ? qty : null, manufactured: 0,
        checked_by: chance(0.5) ? admin.id : owner.id, checked_at: checkedAt,
      }
    }),
  }

  return {
    users, products, orders, lines, shifts, manufacturing, archive,
    stock,
    movements: [],
    freight, rebookWarnings, shipments, consignments, links, syncRuns,
    stockChecks: [lastCheck],
    addressBook, destinations,
  }
}
