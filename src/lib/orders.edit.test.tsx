import { renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useEditOrder, useUnwrapOrder } from './orders'

const rpcMock = vi.fn()
vi.mock('./supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => rpcMock(...a), channel: () => ({ on() { return this }, subscribe() { return this } }), removeChannel: () => {} },
}))

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

test('useEditOrder maps args to the RPC parameter names', async () => {
  rpcMock.mockResolvedValue({ data: { ok: true, shortfalls: [] }, error: null })
  const { result } = renderHook(() => useEditOrder(), { wrapper })
  await result.current.mutateAsync({
    orderId: 'o1', customer: 'Kingsmere Supply Partners', invoice: 'INV-1', notes: 'Handwritten: REAR DOCK',
    lines: [{ product_id: 'p1', size_code: '5L', qty_needed: 8, qty_allocated: 2, is_empty: false }],
  })
  expect(rpcMock).toHaveBeenCalledWith('edit_order', {
    p_order: 'o1', p_customer: 'Kingsmere Supply Partners', p_invoice: 'INV-1', p_notes: 'Handwritten: REAR DOCK',
    p_lines: [{ product_id: 'p1', size_code: '5L', qty_needed: 8, qty_allocated: 2, is_empty: false }],
  })
})

test('useEditOrder surfaces shortfalls', async () => {
  rpcMock.mockResolvedValue({ data: { ok: true, shortfalls: [{ product_name: 'Floor', size: '5L', requested: 6, allocated: 4 }] }, error: null })
  const { result } = renderHook(() => useEditOrder(), { wrapper })
  const r = await result.current.mutateAsync({ orderId: 'o1', customer: 'C', invoice: null, lines: [], notes: null })
  expect(r.shortfalls).toEqual([{ product_name: 'Floor', size: '5L', requested: 6, allocated: 4 }])
})

test('useUnwrapOrder calls unwrap_order', async () => {
  rpcMock.mockResolvedValue({ data: { ok: true }, error: null })
  const { result } = renderHook(() => useUnwrapOrder(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o9' })
  expect(rpcMock).toHaveBeenCalledWith('unwrap_order', { p_order: 'o9' })
})
