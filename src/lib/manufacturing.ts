import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'
import type { LogRecord } from './manufacturingLog'

export type StaleReason = 'not_in_progress' | 'no_line' | 'already_full' | 'qty_changed'

export type ManufactureResult = RpcResult & {
  allocated?: number
  to_stock?: number
  order_id?: string
  customer_name?: string
  invoice_number?: string | null
  reason?: StaleReason
}

export type ManufactureInput = {
  product_id: string
  size_code: string
  qty: number
  order_ids: string[]
}

export function useRecordManufacture() {
  return useMutation({
    mutationFn: async (v: ManufactureInput): Promise<ManufactureResult> =>
      (await rpc('record_manufacture', {
        p_product: v.product_id, p_size: v.size_code, p_qty: v.qty, p_order_ids: v.order_ids,
      })) as ManufactureResult,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['stock'] })
      queryClient.invalidateQueries({ queryKey: ['manufacturing'] })
    },
  })
}

/**
 * Correct a recorded run, or remove it. The difference moves through live stock
 * on the database side; STOCK_SHORT (detail = boxes on hand) means the boxes are
 * on an order and the run can't shrink that far until they are freed.
 */
export type AmendResult = RpcResult & { stock_delta?: number }

export function useEditManufacture() {
  return useMutation({
    mutationFn: async (v: { record_id: string; qty: number }): Promise<AmendResult> =>
      (await rpc('edit_manufacture', { p_record: v.record_id, p_qty: v.qty })) as AmendResult,
    onSuccess: invalidateAfterAmend,
  })
}

export function useDeleteManufacture() {
  return useMutation({
    mutationFn: async (v: { record_id: string }): Promise<AmendResult> =>
      (await rpc('delete_manufacture', { p_record: v.record_id })) as AmendResult,
    onSuccess: invalidateAfterAmend,
  })
}

function invalidateAfterAmend() {
  queryClient.invalidateQueries({ queryKey: ['stock'] })
  queryClient.invalidateQueries({ queryKey: ['manufacturing'] })
}

type RawLogRecord = {
  id: string
  created_at: string
  quantity: number
  size_code: string | null
  source: 'manual' | 'wrap_inferred'
  products: { name: string } | null
  users: { name: string } | null
}

/**
 * One day's runs with the time and the person attached — what the Made grid drops
 * to fit a product × size matrix. Newest first, ordered by the database as well as
 * the client, so two runs landing in the same minute still come back in a settled
 * order rather than whatever the planner happened to produce.
 */
export function useManufacturingLog(date: string) {
  return useQuery({
    queryKey: ['manufacturing', 'log', date],
    queryFn: async (): Promise<LogRecord[]> => {
      const { data, error } = await supabase
        .from('manufacturing_records')
        .select('id, created_at, quantity, size_code, source, products(name), users(name)')
        .eq('company', 'KC')
        .eq('made_on', date)
        .order('created_at', { ascending: false })
      if (error) throw error
      return ((data ?? []) as unknown as RawLogRecord[]).map((r) => ({
        id: r.id,
        created_at: r.created_at,
        quantity: r.quantity,
        size_code: r.size_code,
        source: r.source,
        product_name: r.products?.name ?? null,
        actor_name: r.users?.name ?? null,
      }))
    },
  })
}

export type MadeRecord = { product_id: string; size_code: string; quantity: number }

/** Everything manufactured on one Melbourne day, Kestrel Clean only. */
export function useManufacturedOn(date: string) {
  return useQuery({
    queryKey: ['manufacturing', date],
    queryFn: async (): Promise<MadeRecord[]> => {
      const { data, error } = await supabase
        .from('manufacturing_records')
        .select('product_id, size_code, quantity')
        .eq('company', 'KC')
        .eq('made_on', date)
      if (error) throw error
      return ((data ?? []) as { product_id: string; size_code: string | null; quantity: number }[])
        .filter((r): r is MadeRecord => r.size_code !== null)
    },
  })
}
