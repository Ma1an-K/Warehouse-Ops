import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useRecordManufacture } from './manufacturing'

const rpcMock = vi.fn()
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpcMock(...a) } }))

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

test('useRecordManufacture maps args to the RPC parameter names', async () => {
  rpcMock.mockResolvedValue({ data: { ok: true, allocated: 7, to_stock: 3 }, error: null })
  const { result } = renderHook(() => useRecordManufacture(), { wrapper })
  const r = await result.current.mutateAsync({ product_id: 'p1', size_code: '5L', qty: 10, order_ids: ['o1'] })
  expect(rpcMock).toHaveBeenCalledWith('record_manufacture', {
    p_product: 'p1', p_size: '5L', p_qty: 10, p_order_ids: ['o1'],
  })
  expect(r).toMatchObject({ ok: true, allocated: 7, to_stock: 3 })
})

test('useRecordManufacture surfaces STALE_PLAN context to the caller', async () => {
  rpcMock.mockResolvedValue({ data: { ok: false, error_code: 'STALE_PLAN', order_id: 'o1', customer_name: 'Woolies', invoice_number: 'INV-1051', reason: 'already_full' }, error: null })
  const { result } = renderHook(() => useRecordManufacture(), { wrapper })
  const r = await result.current.mutateAsync({ product_id: 'p1', size_code: '5L', qty: 10, order_ids: ['o1'] })
  await waitFor(() => expect(r.ok).toBe(false))
  expect(r.reason).toBe('already_full')
  expect(r.customer_name).toBe('Woolies')
})
