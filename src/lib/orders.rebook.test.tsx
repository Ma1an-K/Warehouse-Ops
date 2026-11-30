import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useClearRebookWarning, useOrders, useUnwrapOrder } from './orders'

// The Rebook warning (0071) as the pages get it: the open one on each Order,
// and the calls that set and clear it.
const rpcMock = vi.fn()
let rows: unknown[] = []
vi.mock('./supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpcMock(...a),
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: rows, error: null }) }) }),
    channel: () => ({ on() { return this }, subscribe() { return this } }), removeChannel: () => {},
  },
}))

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
beforeEach(() => { queryClient.clear(); rpcMock.mockReset() })

const raw = (id: string, warnings?: unknown[]) => ({
  id, customer_name: 'C', invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status: 'in_progress',
  allocate_on: true, no_pallet: false, ship_to: null, purchase_order: null, order_lines: [], order_freight: null,
  ...(warnings ? { order_rebook_warnings: warnings } : {}),
})

test('an Order carries its open Rebook warning; closed ones are history and none is null', async () => {
  rows = [
    raw('a', [
      { freight_company: 'Freight broker 2', carrier: null, consignment: null, cleared_at: '2026-11-21T00:00:00Z' },
      { freight_company: 'Freight broker 1', carrier: 'Carrier A', consignment: 'MS1', cleared_at: null },
    ]),
    raw('b', [{ freight_company: 'Freight broker 3', carrier: null, consignment: null, cleared_at: '2026-11-21T00:00:00Z' }]),
    raw('c'),
  ]
  const { result } = renderHook(() => useOrders('in_progress'), { wrapper })
  await waitFor(() => expect(result.current.data).toHaveLength(3))
  expect(result.current.data!.map((o) => o.rebook_warning)).toEqual([
    { freight_company: 'Freight broker 1', carrier: 'Carrier A', consignment: 'MS1' }, null, null,
  ])
})

test('Move back anyway sends p_booked; a plain move back is the call it always was', async () => {
  rpcMock.mockResolvedValue({ data: { ok: true }, error: null })
  const { result } = renderHook(() => useUnwrapOrder(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o1', booked: true })
  expect(rpcMock).toHaveBeenLastCalledWith('unwrap_order', { p_order: 'o1', p_booked: true })
  await result.current.mutateAsync({ orderId: 'o2' })
  expect(rpcMock).toHaveBeenLastCalledWith('unwrap_order', { p_order: 'o2' })
})

test("I've cancelled it and Ignore clear the warning by name", async () => {
  rpcMock.mockResolvedValue({ data: { ok: true }, error: null })
  const { result } = renderHook(() => useClearRebookWarning(), { wrapper })
  await result.current.mutateAsync({ orderId: 'o1', how: 'cancelled' })
  expect(rpcMock).toHaveBeenLastCalledWith('clear_rebook_warning', { p_order: 'o1', p_how: 'cancelled' })
  await result.current.mutateAsync({ orderId: 'o1', how: 'ignored' })
  expect(rpcMock).toHaveBeenLastCalledWith('clear_rebook_warning', { p_order: 'o1', p_how: 'ignored' })
})
