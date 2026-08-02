import { renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useCreateOrder, useEditOrder } from './orders'

const rpcMock = vi.fn().mockResolvedValue({ data: { ok: true }, error: null })
vi.mock('./supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => rpcMock(...a), channel: () => ({ on() { return this }, subscribe() { return this } }), removeChannel: () => {} },
}))

const wrapper = ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>

beforeEach(() => { rpcMock.mockClear() })

test('useCreateOrder passes notes through', async () => {
  const { result } = renderHook(() => useCreateOrder(), { wrapper })
  await result.current.mutateAsync({ customer: 'Kingsmere Supply Partners', invoice: 'INV-1', allocate: true, lines: [], notes: 'Handwritten: MYERS' })
  expect(rpcMock).toHaveBeenCalledWith('create_order', {
    p_customer: 'Kingsmere Supply Partners', p_invoice: 'INV-1', p_allocate: true, p_lines: [], p_notes: 'Handwritten: MYERS',
  })
})

test('useEditOrder passes notes through', async () => {
  const { result } = renderHook(() => useEditOrder(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o1', customer: 'C', invoice: null, lines: [], notes: null })
  expect(rpcMock).toHaveBeenCalledWith('edit_order', {
    p_order: 'o1', p_customer: 'C', p_invoice: null, p_lines: [], p_notes: null,
  })
})
