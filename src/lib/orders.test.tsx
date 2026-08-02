import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useOrders } from './orders'

const eq = vi.fn().mockResolvedValue({
  data: [{
    id: 'o1', customer_name: 'Acme', invoice_number: 'INV1', status: 'wrapped', allocate_on: true,
    order_lines: [
      { product_id: 'p1', size_code: '5L', qty_needed: 3, qty_allocated: 3, products: { name: 'Floor' }, sizes: { box_weight_kg: 15 } },
      { product_id: 'p1', size_code: '1L', qty_needed: 2, qty_allocated: 1, products: { name: 'Floor' }, sizes: { box_weight_kg: 9 } },
    ],
  }],
  error: null,
})
const channelMock = { on: vi.fn(), subscribe: vi.fn().mockReturnValue({}) }
channelMock.on.mockReturnValue(channelMock)
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq }) }),
    channel: () => channelMock,
    removeChannel: vi.fn(),
  },
}))

function wrap({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

test('useOrders maps nested lines and computes weight from allocated boxes', async () => {
  const { result } = renderHook(() => useOrders('wrapped'), { wrapper: wrap })
  await waitFor(() => expect(result.current.data).toHaveLength(1))
  const o = result.current.data![0]
  expect(o.lines[0]).toMatchObject({ product_name: 'Floor', size_code: '5L', qty_allocated: 3 })
  // weight = 3*15 + 1*9 = 54
  expect(o.weight_kg).toBe(54)
})
