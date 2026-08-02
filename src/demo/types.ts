/** The shape of the demo's in-memory database. Mirrors the real schema. */

export type Role = 'employee' | 'admin' | 'owner'
export type Company = 'EW' | 'EM'
export type OrderStatus = 'in_progress' | 'wrapped' | 'completed'
export type MovementReason = 'scan' | 'wrap' | 'manufacture' | 'correction' | 'delete' | 'manual'

export type User = {
  id: string
  name: string
  role: Role
  active: boolean
  pin: string
  show_in_timesheets: boolean
  created_at: string
}

export type Product = {
  id: string
  name: string
  colour_hex: string
  company: Company
  active: boolean
  sizes: string[]
  created_at: string
}

export type Order = {
  id: string
  customer_name: string
  invoice_number: string | null
  status: OrderStatus
  allocate_on: boolean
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
  qty_needed: number
  qty_allocated: number
  is_empty: boolean
}

export type Shift = {
  id: string
  user_id: string
  work_date: string
  time_in: string | null
  time_out: string | null
}

export type MfgRecord = {
  id: string
  company: Company
  made_on: string
  product_id: string
  size_code: string | null
  quantity: number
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
