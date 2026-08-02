import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc } from './rpc'

export type EmRecord = { id: string; made_on: string; product_name: string; quantity: number }

type RawEmRecord = { id: string; made_on: string; quantity: number; products: { name: string } | null }

/** Enzyme Magic manufacturing across an inclusive date range, newest first. */
export function useEmRecords(from: string, to: string) {
  return useQuery({
    queryKey: ['manufacturing', 'EM', from, to],
    queryFn: async (): Promise<EmRecord[]> => {
      const { data, error } = await supabase
        .from('manufacturing_records')
        .select('id, made_on, quantity, products(name)')
        .eq('company', 'EM')
        .gte('made_on', from).lte('made_on', to)
        .order('made_on', { ascending: false })
      if (error) throw error
      return ((data ?? []) as unknown as RawEmRecord[]).map((r) => ({
        id: r.id, made_on: r.made_on, quantity: r.quantity, product_name: r.products?.name ?? '',
      }))
    },
  })
}

export function useRecordEmManufacture() {
  return useMutation({
    mutationFn: (v: { product_id: string; qty: number }) =>
      rpc('record_em_manufacture', { p_product: v.product_id, p_qty: v.qty }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['manufacturing'] }),
  })
}
