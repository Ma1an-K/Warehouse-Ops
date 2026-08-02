import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useStock } from './stock'

const order = vi.fn().mockResolvedValue({
  data: [
    { product_id: '1', product_name: 'Floor', size_code: '1L', quantity: 3 },
    { product_id: '1', product_name: 'Floor', size_code: '5L', quantity: 0 },
  ], error: null,
})
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ order }) }),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
  },
}))

function wrap({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

test('useStock returns rows from stock_levels including missing-as-0', async () => {
  const { result } = renderHook(() => useStock(), { wrapper: wrap })
  await waitFor(() => expect(result.current.data).toHaveLength(2))
  expect(result.current.data!.find((r) => r.size_code === '5L')!.quantity).toBe(0)
})
