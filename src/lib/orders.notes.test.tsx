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
  await result.current.mutateAsync({ customer: 'Kingsmere Supply Partners', invoice: 'INV-1', allocate: true, lines: [], notes: 'Handwritten: REAR DOCK' })
  expect(rpcMock).toHaveBeenCalledWith('create_order', {
    p_customer: 'Kingsmere Supply Partners', p_invoice: 'INV-1', p_allocate: true, p_lines: [], p_notes: 'Handwritten: REAR DOCK',
  })
})

test('useCreateOrder sends the delivery address only when there is one', async () => {
  const { result } = renderHook(() => useCreateOrder(), { wrapper })
  const shipTo = { name: 'Ellery & Sons', street: '12 Lantern St', suburb: 'Lantern', state: 'NSW', postcode: '2165' }
  await result.current.mutateAsync({ customer: 'Kingsmere Supply Partners', invoice: null, allocate: true, lines: [], notes: null, shipTo })
  expect(rpcMock).toHaveBeenCalledWith('create_order', expect.objectContaining({ p_ship_to: shipTo }))
})

test('useEditOrder passes notes through', async () => {
  const { result } = renderHook(() => useEditOrder(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o1', customer: 'C', invoice: null, lines: [], notes: null })
  expect(rpcMock).toHaveBeenCalledWith('edit_order', {
    p_order: 'o1', p_customer: 'C', p_invoice: null, p_lines: [], p_notes: null,
  })
})

test('useCreateOrder sends the customer PO only when there is one', async () => {
  const { result } = renderHook(() => useCreateOrder(), { wrapper })
  await result.current.mutateAsync({ customer: 'Redgum', invoice: null, allocate: true, lines: [], notes: null, purchaseOrder: 'PV317044' })
  expect(rpcMock).toHaveBeenLastCalledWith('create_order', expect.objectContaining({ p_purchase_order: 'PV317044' }))

  await result.current.mutateAsync({ customer: 'Redgum', invoice: null, allocate: true, lines: [], notes: null, purchaseOrder: null })
  expect(rpcMock.mock.lastCall![1]).not.toHaveProperty('p_purchase_order')
})

test('useEditOrder sends the customer PO whenever it is given, blank included, so it can be cleared', async () => {
  const { result } = renderHook(() => useEditOrder(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o1', customer: 'C', invoice: null, lines: [], notes: null, purchaseOrder: '' })
  expect(rpcMock).toHaveBeenLastCalledWith('edit_order', expect.objectContaining({ p_purchase_order: '' }))

  await result.current.mutateAsync({ orderId: 'o1', customer: 'C', invoice: null, lines: [], notes: null, purchaseOrder: 'PO619' })
  expect(rpcMock).toHaveBeenLastCalledWith('edit_order', expect.objectContaining({ p_purchase_order: 'PO619' }))
})
