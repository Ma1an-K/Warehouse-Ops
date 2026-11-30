import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { useTableInvalidation } from './realtime'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'
import type { Broker2JobRecord, Broker1DraftRecord, Destination, FreightBooking, FreightExtra, SavedPallet } from './freight'
import { parseShipTo, type ShipTo } from './shipTo'
import type { BookedVia, FreightCompany } from './booking'

export type OrderStatus = 'in_progress' | 'wrapped' | 'booked' | 'completed'
export type OrderLine = { product_id: string; product_name: string; size_code: string; qty_needed: number; qty_allocated: number; box_weight_kg: number; is_empty: boolean }
// The shared freight record: the warehouse's pallet rows (sizes only, until the
// quote form adds weights) and the quote. No destination until someone quotes.
// measured is worked out by the database (0069).
export type SavedFreight = { destination: Destination | null; pallets: SavedPallet[]; measured: boolean; extras: FreightExtra[]; instructions?: string | null; booking?: FreightBooking | null; broker2_job?: Broker2JobRecord | null; broker1_draft?: Broker1DraftRecord | null }
export type Order = { id: string; customer_name: string; invoice_number: string | null; notes: string | null; created_at: string; status: OrderStatus; allocate_on: boolean; no_pallet: boolean; lines: OrderLine[]; weight_kg: number; freight: SavedFreight | null; ship_to: ShipTo | null; purchase_order: string | null
  /** Who is collecting a Booked Order, and how it was booked (0070); null when not known or not Booked. */
  freight_company: FreightCompany | null; carrier: string | null; booked_via: BookedVia | null
  /** The open Rebook warning (0071): the booking it had when it was moved back from Booked; null when there is none. */
  rebook_warning: RebookWarning | null }
/** A snapshot of the booking a Booked Order had when it was moved back to in progress. */
export type RebookWarning = { freight_company: FreightCompany | null; carrier: string | null; consignment: string | null }
export type NewOrderLine = { product_id: string; size_code: string; qty: number; empty: boolean }

type RawLine = { product_id: string; size_code: string; qty_needed: number; qty_allocated: number; is_empty: boolean; products: { name: string } | null; sizes: { box_weight_kg: number } | null }
type RawOrder = { id: string; customer_name: string; invoice_number: string | null; notes: string | null; created_at: string; status: OrderStatus; allocate_on: boolean; no_pallet: boolean; ship_to: unknown; purchase_order: string | null; freight_company?: FreightCompany | null; carrier?: string | null; booked_via?: BookedVia | null; order_rebook_warnings?: (RebookWarning & { cleared_at: string | null })[]; order_lines: RawLine[]; order_freight: SavedFreight | SavedFreight[] | null }

const SELECT = 'id, customer_name, invoice_number, notes, created_at, status, allocate_on, no_pallet, ship_to, purchase_order, freight_company, carrier, booked_via, order_rebook_warnings(freight_company, carrier, consignment, cleared_at), order_lines(product_id, size_code, qty_needed, qty_allocated, is_empty, products(name), sizes(box_weight_kg)), order_freight(destination, pallets, measured, extras, instructions, booking, broker2_job, broker1_draft)'

function toOrder(r: RawOrder): Order {
  const lines: OrderLine[] = (r.order_lines ?? []).map((l) => ({
    product_id: l.product_id, product_name: l.products?.name ?? '', size_code: l.size_code,
    qty_needed: l.qty_needed, qty_allocated: l.qty_allocated,
    box_weight_kg: Number(l.sizes?.box_weight_kg ?? 0), is_empty: l.is_empty,
  }))
  // Empty lines are bottles, not boxes — they weigh nothing in box terms.
  const weight_kg = lines.reduce((sum, l) => sum + (l.is_empty ? 0 : l.qty_allocated * l.box_weight_kg), 0)
  // PostgREST embeds a one-to-one as an object, but an array is accepted too.
  const f = Array.isArray(r.order_freight) ? (r.order_freight[0] ?? null) : (r.order_freight ?? null)
  const freight = f ? { destination: f.destination ?? null, pallets: f.pallets ?? [], measured: f.measured === true, extras: f.extras, instructions: f.instructions ?? null, booking: f.booking ?? null, broker2_job: f.broker2_job ?? null, broker1_draft: f.broker1_draft ?? null } : null
  // Closed warnings are kept as history; an Order has at most one open.
  const open = (r.order_rebook_warnings ?? []).find((w) => w.cleared_at === null)
  const rebook_warning = open ? { freight_company: open.freight_company ?? null, carrier: open.carrier ?? null, consignment: open.consignment ?? null } : null
  return { id: r.id, customer_name: r.customer_name, invoice_number: r.invoice_number, notes: r.notes, created_at: r.created_at, status: r.status, allocate_on: r.allocate_on, no_pallet: r.no_pallet === true, lines, weight_kg, freight, ship_to: parseShipTo(r.ship_to), purchase_order: r.purchase_order, freight_company: r.freight_company ?? null, carrier: r.carrier ?? null, booked_via: r.booked_via ?? null, rebook_warning }
}

/** Keeps every ['orders'] query live. Shared: one channel however many callers. */
export function useOrdersRealtime() {
  useTableInvalidation('orders-changes', ['orders', 'order_lines', 'order_rebook_warnings'], 'orders')
}

export function useOrders(status: OrderStatus) {
  useOrdersRealtime()
  return useQuery({
    queryKey: ['orders', status],
    queryFn: async (): Promise<Order[]> => {
      const { data, error } = await supabase.from('orders').select(SELECT).eq('status', status)
      if (error) throw error
      return ((data ?? []) as unknown as RawOrder[]).map(toOrder)
    },
  })
}

export type OrderCounts = { in_progress: number; wrapped: number; booked: number }

export function useOrderCounts() {
  return useQuery({
    queryKey: ['orders', 'counts'],
    queryFn: async (): Promise<OrderCounts> => {
      const { data, error } = await supabase.from('orders').select('status').in('status', ['in_progress', 'wrapped', 'booked'])
      if (error) throw error
      const rows = (data ?? []) as { status: OrderStatus }[]
      return {
        in_progress: rows.filter((r) => r.status === 'in_progress').length,
        wrapped: rows.filter((r) => r.status === 'wrapped').length,
        booked: rows.filter((r) => r.status === 'booked').length,
      }
    },
  })
}

export function useCreateOrder() {
  return useMutation({
    mutationFn: (v: { customer: string; invoice: string | null; allocate: boolean; lines: NewOrderLine[]; notes: string | null; shipTo?: ShipTo | null; purchaseOrder?: string | null }): Promise<RpcResult & { order_id?: string }> =>
      rpc('create_order', {
        p_customer: v.customer, p_invoice: v.invoice, p_allocate: v.allocate, p_lines: v.lines, p_notes: v.notes,
        // Left out when there is none, so an order without an address is the same call it always was.
        ...(v.shipTo ? { p_ship_to: v.shipTo } : {}),
        // Likewise the customer PO.
        ...(v.purchaseOrder ? { p_purchase_order: v.purchaseOrder } : {}),
      }) as Promise<RpcResult & { order_id?: string }>,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
}

export type WrapPlan = {
  already_full: boolean
  needs_manufacture: boolean
  from_stock: { product_id: string; product_name: string; size: string; qty: number }[]
  to_manufacture: { product_id: string; product_name: string; size: string; qty: number }[]
}

function invalidateOrdersAndStock() {
  queryClient.invalidateQueries({ queryKey: ['orders'] })
  queryClient.invalidateQueries({ queryKey: ['stock'] })
  // wrap_order can write manufacturing records, so the Made grid may be stale too
  queryClient.invalidateQueries({ queryKey: ['manufacturing'] })
}

export function useWrapPlan() {
  return useMutation({
    mutationFn: (v: { orderId: string }): Promise<RpcResult & { plan?: WrapPlan }> =>
      rpc('wrap_order_plan', { p_order: v.orderId }) as Promise<RpcResult & { plan?: WrapPlan }>,
  })
}

/**
 * What a Wrapped Order is going out on, as its card says it: No pallet, Measured
 * (every pallet row has its type and sizes) or Not measured. See migration 0069.
 */
export type PalletState = 'no_pallet' | 'measured' | 'not_measured'
export function palletState(o: Order): PalletState {
  if (o.no_pallet) return 'no_pallet'
  return o.freight?.measured ? 'measured' : 'not_measured'
}

/**
 * Done: wraps as No pallet, or on a pallet with the rows measured (an empty
 * list is Measure later). Stock and From wrap are as they always were.
 */
export function useWrapOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string; noPallet?: boolean; pallets?: SavedPallet[] }) => rpc('wrap_order', {
      p_order: v.orderId, p_no_pallet: v.noPallet ?? false,
      ...(v.pallets !== undefined ? { p_pallets: v.pallets } : {}),
    }),
    onSuccess: invalidateOrdersAndStock,
  })
}

/** The warehouse's measurements on a Wrapped Order. Measuring puts a No pallet Order back on a pallet. */
export function useSaveOrderPallets() {
  return useMutation({
    mutationFn: (v: { orderId: string; pallets: SavedPallet[] }) => rpc('save_order_pallets', { p_order: v.orderId, p_pallets: v.pallets }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['orders'] }) },
  })
}

/** No pallet, changeable while the Order is Wrapped. */
export function useSetNoPallet() {
  return useMutation({
    mutationFn: (v: { orderId: string; noPallet: boolean }) => rpc('set_order_no_pallet', { p_order: v.orderId, p_no_pallet: v.noPallet }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['orders'] }) },
  })
}

export function useSendOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('send_order', { p_order: v.orderId }),
    // Sent out writes the Order's shipment, Out for delivery on the Freight page.
    onSuccess: () => { invalidateOrdersAndStock(); queryClient.invalidateQueries({ queryKey: ['shipments'] }) },
  })
}

export function useDeleteOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('delete_order', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
  })
}

export type AllocateResult = RpcResult & { allocated?: number; still_short?: number; short?: number }

/** Moves what live stock can give onto one order line. See migration 0027. */
export function useAllocateFromStock() {
  return useMutation({
    mutationFn: (v: { orderId: string; product_id: string; size_code: string }) =>
      rpc('allocate_from_stock', {
        p_order: v.orderId, p_product: v.product_id, p_size: v.size_code,
      }) as Promise<AllocateResult>,
    onSuccess: invalidateOrdersAndStock,
  })
}

export type EditOrderLine = { product_id: string; size_code: string; qty_needed: number; qty_allocated: number; is_empty: boolean }
export type Shortfall = { product_name: string; size: string; requested: number; allocated: number }

export function useEditOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string; customer: string; invoice: string | null; lines: EditOrderLine[]; notes: string | null; shipTo?: ShipTo; purchaseOrder?: string }): Promise<RpcResult & { shortfalls?: Shortfall[] }> =>
      rpc('edit_order', {
        p_order: v.orderId, p_customer: v.customer, p_invoice: v.invoice, p_lines: v.lines, p_notes: v.notes,
        // Sent whole, blank parts included: every part blank is how an address is removed.
        ...(v.shipTo ? { p_ship_to: v.shipTo } : {}),
        // Sent whenever given, blank included: blank is how a PO is removed.
        ...(v.purchaseOrder !== undefined ? { p_purchase_order: v.purchaseOrder } : {}),
      }) as Promise<RpcResult & { shortfalls?: Shortfall[] }>,
    onSuccess: invalidateOrdersAndStock,
  })
}

/**
 * Back to in progress. A Booked Order needs `booked` ("Move back anyway"): it
 * is un-booked in the app only and left with a Rebook warning (0071). Without
 * it a Booked Order is refused with BOOKED.
 */
export function useUnwrapOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string; booked?: boolean }) =>
      rpc('unwrap_order', { p_order: v.orderId, ...(v.booked ? { p_booked: true } : {}) }),
    onSuccess: invalidateOrdersAndStock,
  })
}

/** "I've cancelled it" or "Ignore" on a Rebook warning; who and when are recorded. */
export function useClearRebookWarning() {
  return useMutation({
    mutationFn: (v: { orderId: string; how: 'cancelled' | 'ignored' }) =>
      rpc('clear_rebook_warning', { p_order: v.orderId, p_how: v.how }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['orders'] }) },
  })
}

/**
 * Wrapped -> booked, with who is collecting when known (0048, 0070). Either
 * detail may be left out; Our driver keeps no Carrier.
 */
export function useBookOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string; freightCompany?: FreightCompany | null; carrier?: string | null }) => rpc('book_order', {
      p_order: v.orderId, p_freight_company: v.freightCompany ?? null, p_carrier: v.carrier?.trim() || null,
    }),
    onSuccess: invalidateOrdersAndStock,
  })
}

/**
 * Undo on an Order auto-booked from its notes: back to Wrapped, and its notes
 * never book it again (0072).
 */
export function useUndoAutoBook() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('undo_auto_book', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
  })
}

export function useUnbookOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('unbook_order', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
  })
}
