import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc } from './rpc'

export type KhRecord = { id: string; made_on: string; product_name: string; quantity: number }

type RawKhRecord = { id: string; made_on: string; quantity: number; products: { name: string } | null }

/** Kestrel Home manufacturing across an inclusive date range, newest first. */
export function useKhRecords(from: string, to: string) {
  return useQuery({
    queryKey: ['manufacturing', 'KH', from, to],
    queryFn: async (): Promise<KhRecord[]> => {
      const { data, error } = await supabase
        .from('manufacturing_records')
        .select('id, made_on, quantity, products(name)')
        .eq('company', 'KH')
        .gte('made_on', from).lte('made_on', to)
        .order('made_on', { ascending: false })
      if (error) throw error
      return ((data ?? []) as unknown as RawKhRecord[]).map((r) => ({
        id: r.id, made_on: r.made_on, quantity: r.quantity, product_name: r.products?.name ?? '',
      }))
    },
  })
}

export function useRecordKhManufacture() {
  return useMutation({
    mutationFn: (v: { product_id: string; qty: number }) =>
      rpc('record_kh_manufacture', { p_product: v.product_id, p_qty: v.qty }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['manufacturing'] }),
  })
}
