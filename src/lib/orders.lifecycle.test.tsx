import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useWrapPlan } from './orders'

const rpc = vi.fn().mockResolvedValue({ data: { ok: true, plan: { already_full: false, needs_manufacture: true, from_stock: [], to_manufacture: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 4 }] } }, error: null })
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))

function wrap({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

test('useWrapPlan returns the reconcile plan', async () => {
  const { result } = renderHook(() => useWrapPlan(), { wrapper: wrap })
  let res: { ok: boolean; plan?: { needs_manufacture: boolean } } = { ok: false }
  await act(async () => { res = await result.current.mutateAsync({ orderId: 'o1' }) })
  await waitFor(() => expect(res.ok).toBe(true))
  expect(res.plan!.needs_manufacture).toBe(true)
  expect(rpc).toHaveBeenCalledWith('wrap_order_plan', { p_order: 'o1' })
})
