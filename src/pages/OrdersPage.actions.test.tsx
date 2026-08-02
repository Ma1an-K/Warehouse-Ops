import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

const wrapPlan = vi.fn()
const wrapOrder = vi.fn().mockResolvedValue({ ok: true })
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 0 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [{ id: 'o1', customer_name: 'Acme', invoice_number: null, notes: null, status: 'in_progress', allocate_on: true, weight_kg: 0,
      lines: [{ product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 2, box_weight_kg: 15, is_empty: false }] }] : [],
    isLoading: false,
  }),
  useWrapPlan: () => ({ mutateAsync: wrapPlan, isPending: false }),
  useWrapOrder: () => ({ mutateAsync: wrapOrder, isPending: false }),
  useSendOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function wrap(ui: React.ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

test('Wrap needing manufacture opens confirm dialog, confirms → wrap_order', async () => {
  wrapPlan.mockResolvedValueOnce({ ok: true, plan: { already_full: false, needs_manufacture: true, from_stock: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 2 }], to_manufacture: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 4 }] } })
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /^wrap$/i }))
  await waitFor(() => expect(wrapPlan).toHaveBeenCalledWith({ orderId: 'o1' }))
  // dialog lists the manufacturing
  await screen.findByText(/record.*manufactured|manufactured/i)
  expect(screen.getByText(/4/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
  await waitFor(() => expect(wrapOrder).toHaveBeenCalledWith({ orderId: 'o1' }))
})

test('Wrap fully satisfiable from stock calls wrapOrder directly without dialog', async () => {
  wrapPlan.mockResolvedValueOnce({ ok: true, plan: { already_full: false, needs_manufacture: false, from_stock: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 6 }], to_manufacture: [] } })
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /^wrap$/i }))
  await waitFor(() => expect(wrapOrder).toHaveBeenCalledWith({ orderId: 'o1' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})
