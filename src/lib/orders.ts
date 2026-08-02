import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { useTableInvalidation } from './realtime'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'

export type OrderStatus = 'in_progress' | 'wrapped' | 'completed'
export type OrderLine = { product_id: string; product_name: string; size_code: string; qty_needed: number; qty_allocated: number; box_weight_kg: number; is_empty: boolean }
export type Order = { id: string; customer_name: string; invoice_number: string | null; notes: string | null; created_at: string; status: OrderStatus; allocate_on: boolean; lines: OrderLine[]; weight_kg: number }
export type NewOrderLine = { product_id: string; size_code: string; qty: number; empty: boolean }

type RawLine = { product_id: string; size_code: string; qty_needed: number; qty_allocated: number; is_empty: boolean; products: { name: string } | null; sizes: { box_weight_kg: number } | null }
type RawOrder = { id: string; customer_name: string; invoice_number: string | null; notes: string | null; created_at: string; status: OrderStatus; allocate_on: boolean; order_lines: RawLine[] }

const SELECT = 'id, customer_name, invoice_number, notes, created_at, status, allocate_on, order_lines(product_id, size_code, qty_needed, qty_allocated, is_empty, products(name), sizes(box_weight_kg))'

function toOrder(r: RawOrder): Order {
  const lines: OrderLine[] = (r.order_lines ?? []).map((l) => ({
    product_id: l.product_id, product_name: l.products?.name ?? '', size_code: l.size_code,
    qty_needed: l.qty_needed, qty_allocated: l.qty_allocated,
    box_weight_kg: Number(l.sizes?.box_weight_kg ?? 0), is_empty: l.is_empty,
  }))
  // Empty lines are bottles, not boxes — they weigh nothing in box terms.
  const weight_kg = lines.reduce((sum, l) => sum + (l.is_empty ? 0 : l.qty_allocated * l.box_weight_kg), 0)
  return { id: r.id, customer_name: r.customer_name, invoice_number: r.invoice_number, notes: r.notes, created_at: r.created_at, status: r.status, allocate_on: r.allocate_on, lines, weight_kg }
}

function useOrdersRealtime() {
  useTableInvalidation('orders-changes', ['orders', 'order_lines'], 'orders')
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

export function useOrderCounts() {
  return useQuery({
    queryKey: ['orders', 'counts'],
    queryFn: async (): Promise<{ in_progress: number; wrapped: number }> => {
      const { data, error } = await supabase.from('orders').select('status').in('status', ['in_progress', 'wrapped'])
      if (error) throw error
      const rows = (data ?? []) as { status: OrderStatus }[]
      return {
        in_progress: rows.filter((r) => r.status === 'in_progress').length,
        wrapped: rows.filter((r) => r.status === 'wrapped').length,
      }
    },
  })
}

export function useCreateOrder() {
  return useMutation({
    mutationFn: (v: { customer: string; invoice: string | null; allocate: boolean; lines: NewOrderLine[]; notes: string | null }): Promise<RpcResult & { order_id?: string }> =>
      rpc('create_order', { p_customer: v.customer, p_invoice: v.invoice, p_allocate: v.allocate, p_lines: v.lines, p_notes: v.notes }) as Promise<RpcResult & { order_id?: string }>,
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

export function useWrapOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('wrap_order', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
  })
}

export function useSendOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('send_order', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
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
    mutationFn: (v: { orderId: string; customer: string; invoice: string | null; lines: EditOrderLine[]; notes: string | null }): Promise<RpcResult & { shortfalls?: Shortfall[] }> =>
      rpc('edit_order', { p_order: v.orderId, p_customer: v.customer, p_invoice: v.invoice, p_lines: v.lines, p_notes: v.notes }) as Promise<RpcResult & { shortfalls?: Shortfall[] }>,
    onSuccess: invalidateOrdersAndStock,
  })
}

export function useUnwrapOrder() {
  return useMutation({
    mutationFn: (v: { orderId: string }) => rpc('unwrap_order', { p_order: v.orderId }),
    onSuccess: invalidateOrdersAndStock,
  })
}
