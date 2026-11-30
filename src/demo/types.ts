/** The shape of the demo's in-memory database. Mirrors the real schema. */

export type Role = 'employee' | 'admin' | 'owner'
export type Company = 'KC' | 'KH'
export type OrderStatus = 'in_progress' | 'wrapped' | 'booked' | 'completed'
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
  /** Whether they get the in-app notice when somebody else wraps an order. */
  wrapped_alerts: boolean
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
  wrapped_by: string | null
  sent_at: string | null
  /** Loose cartons rather than a pallet: never measured, never quoted. */
  no_pallet: boolean
  ship_to: ShipTo | null
  purchase_order: string | null
  booked_at: string | null
  freight_company: string | null
  carrier: string | null
  booked_via: 'manual' | 'sync' | 'auto' | null
  /** Set by Undo on an auto-booking, so the notes never book it again. */
  auto_book_off: boolean
}

export type ShipTo = { name: string; street: string; suburb: string; state: string; postcode: string }

export type Pallet = { type: 'plain' | 'chep'; length_cm?: number; width_cm?: number; height_cm?: number; pallet_kg?: number; weight_kg?: number }

/** The freight record kept beside an order once anyone measures or quotes it. */
export type OrderFreight = {
  order_id: string
  destination: Record<string, unknown> | null
  pallets: Pallet[]
  extras: string[]
  instructions: string | null
  booking: Record<string, string> | null
  broker1_draft: Record<string, unknown> | null
  broker2_job: Record<string, unknown> | null
}

export type RebookWarning = {
  order_id: string
  freight_company: string | null
  carrier: string | null
  consignment: string | null
  cleared_at: string | null
  cleared_how: 'cancelled' | 'ignored' | 'rebooked' | null
}

/** A sent order on its way: what Out for delivery lists. */
export type Shipment = {
  source_id: string
  customer_name: string
  invoice_number: string | null
  no_pallet: boolean
  freight_company: string | null
  carrier: string | null
  consignment: string | null
  destination: Record<string, unknown> | null
  pallets: Pallet[]
  sent_at: string
  delivered_at: string | null
  delivered_how: 'manual' | 'tracking' | 'not_tracked' | null
}

/** A consignment read from Freight broker 1 by the booking sync, with what the sync decided. */
export type Consignment = {
  carrier: 'broker1'; carrier_id: number; number: string; carrier_consignment_id: string | null
  ref1: string; ref2: string; ref3: string
  to_name: string; to_suburb: string; to_postcode: string; to_state: string
  created_at_carrier: string; status_id: number; status_name: string; status_at: string | null
  left_at: string | null; delayed: boolean; cancelled: boolean; delivered: boolean
  pallet_count: number | null; weight_kg: number | null; pending_ids: number[]; is_test: boolean
  carrier_name: string | null
  state: 'new' | 'matched' | 'suggested' | 'unmatched' | 'dismissed' | 'ignored'
  decision: Record<string, unknown> | null
}

export type ConsignmentLink = {
  carrier: 'broker1'; carrier_id: number; order_ref: string
  kind: 'auto' | 'confirmed' | 'already_sent' | 'rejected'
  applied: 'booked' | 'sent' | null
  evidence: Record<string, unknown> | null
}

export type SyncRun = { started_at: string; ok: boolean | null }

export type StockCheckItem = {
  product_id: string; size_code: string; position: number
  result: 'correct' | 'incorrect'; qty_seen: number; qty_set: number | null; manufactured: number
  checked_by: string | null; checked_at: string
}

export type StockCheck = {
  id: string
  started_by: string | null; started_at: string
  finished_by: string | null; finished_at: string | null
  unchecked: { name: string; size: string }[] | null
  items: StockCheckItem[]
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
  notes: string | null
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
  created_at: string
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
  purchase_order: string | null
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
  freight: OrderFreight[]
  rebookWarnings: RebookWarning[]
  shipments: Shipment[]
  consignments: Consignment[]
  links: ConsignmentLink[]
  syncRuns: SyncRun[]
  stockChecks: StockCheck[]
  /** Freight broker 1's address book: the delivery addresses it already knows. */
  addressBook: { id: number; name: string; street: string; suburb: string; state: string; postcode: string; contact?: string; phone?: string; email?: string }[]
  /** lower(trim(customer)) → where that customer's last order went. */
  destinations: Map<string, Record<string, unknown>>
}

export type Rpc = { ok: true; [k: string]: unknown } | { ok: false; error_code: string; [k: string]: unknown }
