import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'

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
