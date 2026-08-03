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
import type { DemoDb, Order, OrderLine, Product, Shift, MfgRecord, User, ArchivedOrder } from './types'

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
    created_at: new Date(Date.now() - 400 * DAY).toISOString(),
  }))

  const products: Product[] = [
    ...CATALOGUE.map(([name, colour, sizes]) => ({
      id: id('prd'), name, colour_hex: colour, company: 'EW' as const,
      active: true, sizes: [...sizes],
      created_at: new Date(Date.now() - 380 * DAY).toISOString(),
    })),
    ...SISTER.map((name) => ({
      id: id('prd'), name, colour_hex: '#12a47c', company: 'EM' as const,
      active: true, sizes: [] as string[],
      created_at: new Date(Date.now() - 300 * DAY).toISOString(),
    })),
  ]
  const ew = products.filter((p) => p.company === 'EW')
  const em = products.filter((p) => p.company === 'EM')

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

  // A handful wrapped and waiting on the truck.
  for (let i = 0; i < 4; i++) {
    const oid = id('ord')
    const ls = makeLines(oid, int(2, 6), true)
    // Wrapped means every line was filled — that is the app's own rule.
    for (const l of ls) l.qty_allocated = l.qty_needed
    const created = new Date(Date.now() - int(1, 4) * DAY).toISOString()
    orders.push({
      id: oid, customer_name: pick(CUSTOMERS), invoice_number: String(++invoice).padStart(8, '0'),
      status: 'wrapped', allocate_on: true, notes: pick(NOTES) || null,
      created_at: created, wrapped_at: created, sent_at: null,
    })
    lines.push(...ls)
  }

  // The working set: in progress, some short, which is what makes the app
  // interesting to poke at.
  for (let i = 0; i < 9; i++) {
    const oid = id('ord')
    const ls = makeLines(oid, int(2, 8), chance(0.75))
    orders.push({
      id: oid, customer_name: pick(CUSTOMERS), invoice_number: String(++invoice).padStart(8, '0'),
      status: 'in_progress', allocate_on: true, notes: pick(NOTES) || null,
      created_at: new Date(Date.now() - int(0, 6) * DAY).toISOString(),
      wrapped_at: null, sent_at: null,
    })
    lines.push(...ls)
  }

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
  // Sent-out orders. The app never shows these; they exist so the demo has a
  // believable trading history behind it.
  const archive: ArchivedOrder[] = []
  for (let i = 0; i < 180; i++) {
    const when = addDays(today, -int(3, 200))
    const n = int(1, 7)
    const als: ArchivedOrder['lines'] = []
    for (let j = 0; j < n; j++) {
      const p = pick(ew)
      const size = pick(p.sizes)
      const qty = int(1, 10)
      als.push({ product_id: p.id, product_name: p.name, size_code: size, qty_needed: qty, qty_allocated: qty, is_empty: chance(0.05) })
    }
    archive.push({
      id: id('arc'), source_id: id('src'), customer_name: pick(CUSTOMERS),
      invoice_number: String(40_000 + i).padStart(8, '0'),
      notes: pick(NOTES) || null, ordered_on: when, sent_at: `${when}T06:00:00Z`,
      origin: 'app', lines: als,
    })
  }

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
        id: id('mfg'), company: 'EW', made_on: day, product_id: p.id,
        size_code: pick(p.sizes), quantity: int(2, 40), source: chance(0.15) ? 'wrap_inferred' : 'manual',
        actor: pick(users).id,
      })
    }
    if (chance(0.3)) {
      manufacturing.push({
        id: id('mfg'), company: 'EM', made_on: day, product_id: pick(em).id,
        size_code: null, quantity: int(1, 20), source: 'manual', actor: pick(users).id,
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
      })
    }
  }

  return {
    users, products, orders, lines, shifts, manufacturing, archive,
    stock,
    movements: [],
  }
}
