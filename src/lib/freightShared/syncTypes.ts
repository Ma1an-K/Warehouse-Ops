// The shapes the freight sync passes between its parts. Carrier-neutral: a
// reader turns one carrier's replies into a Consignment, and everything after
// that (matching, deciding, storing) works on these types alone. Field names
// follow the columns of freight_consignments and the sync's database functions.
// Pure: no imports and no Deno globals.

export type Carrier = 'broker1'
export type Consignment = {
  carrier: Carrier; carrier_id: number; number: string; carrier_consignment_id: string | null
  ref1: string; ref2: string; ref3: string
  to_name: string; to_suburb: string; to_postcode: string; to_state: string
  created_at: string; status_id: number; status_name: string; status_at: string | null
  left_at: string | null; delayed: boolean; cancelled: boolean
  // At the carrier's delivered status (Complete): the sync's database step marks the linked shipments Delivered (0074).
  delivered: boolean
  pallet_count: number | null; weight_kg: number | null
  pending_ids: number[]; is_test: boolean
  // The trucking company that collects (Carrier A, say): what a sync booking records as the Carrier.
  carrier_name: string | null
}
export type OrderFacts = {
  ref: string; archived: boolean; status: 'in_progress' | 'wrapped' | 'booked' | 'sent'
  customer_name: string; invoice_number: string | null; purchase_order: string | null
  notes: string | null; ship_postcode: string | null
  created_at: string; wrapped_at: string | null; sent_at: string | null
  goods_kg: number; quoted_pallets: number | null; draft_id: number | null
}
export type LinkKind = 'auto' | 'confirmed' | 'already_sent' | 'rejected'
export type Link = { carrier: Carrier; carrier_id: number; order_ref: string; kind: LinkKind; applied: 'booked' | 'sent' | null }
export type StoredConsignment = Consignment & { state: 'new' | 'matched' | 'suggested' | 'unmatched' | 'dismissed' | 'ignored'; decision: Decision | null }
export type Snapshot = {
  orders: OrderFacts[]; links: Link[]; depots: { customer: string; postcode: string }[]
  stored: { carrier_id: number; has_detail: boolean }[]; unsettled: StoredConsignment[]; linked: StoredConsignment[]
}
export type Check = 'agrees' | 'conflicts' | 'unknown'
export type Evidence = {
  keys: ('draft' | 'po' | 'invoice')[]; weight: Check; expected_kg: number | null; actual_kg: number | null
  pallets: Check; order_pallets: number | null; consignment_pallets: number | null; destination: Check; name: Check
  // What settled the destination: the order's own Ship To or notes, or only a depot the customer's goods
  // went to before. Absent when it is unknown, and on evidence stored before 2026-11-26.
  destination_from?: 'ship_to' | 'notes' | 'depot'
}
export type Candidate = { order_ref: string; evidence: Evidence }
export type MoveAction = 'book' | 'send' | 'book_and_send'
export type MarkReason = 'suggest' | 'not_wrapped' | 'shared_key' | 'would_move' | 'cancelled' | 'delayed'
export type Decision =
  | { kind: 'move'; order_ref: string; action: MoveAction; evidence: Evidence }
  | { kind: 'mark'; reason: MarkReason; candidates: Candidate[]; pair?: [string, string]; action?: MoveAction }
  | { kind: 'already_sent'; order_ref: string; evidence: Evidence }
  | { kind: 'unmatched' } | { kind: 'ignore' } | { kind: 'none' }

export type RunCounts = {
  seen: number; details: number; moved: number; marked: number; unmatched: number; already_sent: number; ignored: number; refused: number
}
