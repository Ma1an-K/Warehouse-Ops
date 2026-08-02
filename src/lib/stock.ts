import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc } from './rpc'
import { useTableInvalidation } from './realtime'

export type StockRow = { product_id: string; product_name: string; size_code: string; quantity: number }

export function useStock() {
  useTableInvalidation('stock-changes', ['stock'], 'stock')

  return useQuery({
    queryKey: ['stock'],
    queryFn: async (): Promise<StockRow[]> => {
      const { data, error } = await supabase
        .from('stock_levels').select('product_id, product_name, size_code, quantity')
        .order('product_name, size_code')
      if (error) throw error
      return (data ?? []) as StockRow[]
    },
  })
}

export function useSetStockQuantity() {
  return useMutation({
    mutationFn: (v: { product_id: string; size_code: string; new_qty: number; expected_qty: number }) =>
      rpc('set_stock_quantity', { p_product: v.product_id, p_size: v.size_code, p_new_qty: v.new_qty, p_expected_qty: v.expected_qty }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stock'] }),
  })
}
