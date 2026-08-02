import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc } from './rpc'
export type { RpcResult } from './rpc'

export type Company = 'EW' | 'EM'
export type Product = { id: string; name: string; colour_hex: string | null; company: Company; sizes: string[] }

export function useProducts(company: Company) {
  return useQuery({
    queryKey: ['products', company],
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, colour_hex, company, product_sizes(size_code)')
        .eq('company', company).eq('active', true).order('name')
      if (error) throw error
      return (data ?? []).map((p) => ({
        id: p.id, name: p.name, colour_hex: p.colour_hex, company: p.company as Company,
        sizes: ((p.product_sizes ?? []) as { size_code: string }[]).map((s) => s.size_code),
      }))
    },
  })
}

// A catalog change also affects the Live Stock view (stock_levels derives from
// active EW products × their sizes), so refresh both after an EW mutation.
function invalidateProductViews(company: Company) {
  queryClient.invalidateQueries({ queryKey: ['products', company] })
  if (company === 'EW') queryClient.invalidateQueries({ queryKey: ['stock'] })
}

export function useCreateProduct() {
  return useMutation({
    mutationFn: (v: { name: string; company: Company; colour_hex: string | null; sizes: string[] }) =>
      rpc('admin_create_product', { p_name: v.name, p_company: v.company, p_colour_hex: v.colour_hex, p_sizes: v.sizes }),
    onSuccess: (_r, v) => invalidateProductViews(v.company),
  })
}

export function useUpdateProduct() {
  return useMutation({
    mutationFn: (v: { id: string; company: Company; name: string | null; colour_hex: string; add_sizes: string[]; remove_sizes: string[] }) =>
      rpc('admin_update_product', { p_id: v.id, p_name: v.name, p_colour_hex: v.colour_hex, p_add_sizes: v.add_sizes, p_remove_sizes: v.remove_sizes }),
    onSuccess: (_r, v) => invalidateProductViews(v.company),
  })
}

export function useDeleteProduct() {
  return useMutation({
    mutationFn: (v: { id: string; company: Company }) => rpc('admin_delete_product', { p_id: v.id }),
    onSuccess: (_r, v) => invalidateProductViews(v.company),
  })
}

/**
 * Active EW products in the order they were added to the catalogue, which is the
 * order the warehouse's manufacturing sheet uses. Deliberately NOT the same as
 * useProducts, which sorts alphabetically because that is what makes a long
 * dropdown usable.
 */
export function useProductsInCatalogueOrder() {
  return useQuery({
    queryKey: ['products', 'EW', 'catalogue-order'],
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, created_at')
        .eq('company', 'EW').eq('active', true)
        .order('created_at').order('name')
      if (error) throw error
      return ((data ?? []) as { id: string; name: string }[]).map((p) => ({ id: p.id, name: p.name }))
    },
  })
}
