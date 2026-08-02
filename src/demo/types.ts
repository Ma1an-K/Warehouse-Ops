/** The shape of the demo's in-memory database. Mirrors the real schema. */

export type Role = 'employee' | 'admin' | 'owner'
export type Company = 'EW' | 'EM'
export type OrderStatus = 'in_progress' | 'wrapped' | 'completed'
export type MovementReason = 'scan' | 'wrap' | 'manufacture' | 'correction' | 'delete' | 'manual'

export type User = {
  id: string
  name: string
  role: Role
  /** Deactivated rather than deleted, so history keeps its names. */
  active: boolean
  /** Stored in the clear here because a demo has nothing to protect. In
   *  production this is a bcrypt hash the client can never read. */
  pin: string
  /** Whether they appear in the payroll export. */
  show_in_timesheets: boolean
  created_at: string
}

export type Product = {
  id: string
  name: string
  /** The label colour, used to identify the product at a glance on the floor. */
  colour_hex: string
  company: Company
  active: boolean
  /** Which sizes this product is sold in. Empty for the sister company, which
   *  has no sizes at all. */
  sizes: string[]
  created_at: string
}

export type Order = {
  id: string
  customer_name: string
  invoice_number: string | null
  /** 'completed' never persists here: sending an order moves it to the
   *  archive and deletes the row, so the working set stays the work on the
   *  floor. */
  status: OrderStatus
  /** Whether stock was taken when the order was created. */
  allocate_on: boolean
  /** Anything handwritten on the invoice, as the scanner read it. */
  notes: string | null
  created_at: string
  wrapped_at: string | null
  sent_at: string | null
}

export type OrderLine = {
  id: string
  order_id: string
  product_id: string
  size_code: string
  /** Boxes the customer asked for — or bottles, on an empty line. */
  qty_needed: number
  /** Boxes physically set aside. Short when it is below qty_needed. */
  qty_allocated: number
  /** Bare bottles rather than filled product: never stocked, never made, and
   *  always written fully allocated. */
  is_empty: boolean
}

export type Shift = {
  id: string
  user_id: string
  /** One row per person per day; logging the same day again replaces it. */
  work_date: string
  time_in: string | null
  time_out: string | null
}

export type MfgRecord = {
  id: string
  company: Company
  /** The Melbourne date it was made, not a timestamp. */
  made_on: string
  product_id: string
  /** Null for the sister company, whose products have no sizes. */
  size_code: string | null
  quantity: number
  /** 'wrap_inferred' means nobody recorded this run — it was deduced from a
   *  short order being wrapped. See wrapOrder in rpc.ts. */
  source: 'manual' | 'wrap_inferred'
  actor: string | null
}

export type Movement = {
  id: string
  product_id: string
  size_code: string
  delta: number
  reason: MovementReason
  order_id: string | null
  actor: string | null
  created_at: string
}

/** An order that has been sent out. Kept for analysis; no screen shows it. */
export type ArchivedOrder = {
  id: string
  source_id: string
  customer_name: string
  invoice_number: string | null
  notes: string | null
  ordered_on: string
  sent_at: string | null
  origin: 'app' | 'legacy'
  lines: {
    product_id: string | null
    product_name: string
    size_code: string | null
    qty_needed: number
    qty_allocated: number
    is_empty: boolean
  }[]
}

export type DemoDb = {
  users: User[]
  products: Product[]
  orders: Order[]
  lines: OrderLine[]
  shifts: Shift[]
  manufacturing: MfgRecord[]
  archive: ArchivedOrder[]
  /** `${product_id}|${size_code}` → boxes on the shelf. */
  stock: Map<string, number>
  movements: Movement[]
}

export type Rpc = { ok: true; [k: string]: unknown } | { ok: false; error_code: string; [k: string]: unknown }
