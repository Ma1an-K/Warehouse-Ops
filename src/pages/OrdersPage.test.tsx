import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 2, wrapped: 1 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [
      { id: 'o1', customer_name: 'Acme', invoice_number: 'INV1', notes: null, status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [
          { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 3, qty_allocated: 1, box_weight_kg: 15, is_empty: false },
          { product_id: 'p2', product_name: 'Glass', size_code: '1L', qty_needed: 4, qty_allocated: 4, box_weight_kg: 9, is_empty: false },
          { product_id: 'p3', product_name: 'Oven', size_code: '5L', qty_needed: 5, qty_allocated: 0, box_weight_kg: 15, is_empty: false },
        ] },
    ] : [],
    isLoading: false,
  }),
}))

function wrap(ui: React.ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

test('creating an order lives on the scan page, not here', () => {
  render(wrap(<OrdersPage />))
  expect(screen.queryByRole('button', { name: /new order/i })).toBeNull()
})

test('shows pill counts and in-progress orders, expands to lines', async () => {
  render(wrap(<OrdersPage />))
  expect(screen.getByRole('button', { name: /in progress \(2\)/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /wrapped \(1\)/i })).toBeInTheDocument()
  expect(screen.getByText('Acme')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /expand Acme/i }))
  expect(screen.getByText(/Floor/)).toBeInTheDocument()
  expect(screen.getByText(/1\/3/)).toBeInTheDocument() // allocated/needed
})

test('summary counts fully-allocated product lines, plus a total box count', () => {
  render(wrap(<OrdersPage />))
  // Glass is 4/4 (done); Floor 1/3 and Oven 0/5 are not. Boxes = 3 + 4 + 5.
  expect(screen.getByText(/1 of 3/)).toBeInTheDocument()
  expect(screen.getByText(/products allocated/)).toBeInTheDocument()
  expect(screen.getByText('12')).toBeInTheDocument()
  // Two of three lines are short, so the card says so up front.
  expect(screen.getByText('2 short')).toBeInTheDocument()
})

test('line quantities are colour-coded by whether they are fully allocated', async () => {
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand Acme/i }))
  expect(screen.getByText('4/4')).toHaveClass('qty-full')   // Glass is complete
  expect(screen.getByText('1/3')).toHaveClass('qty-short')  // Floor still wants 2
  expect(screen.getByText('0/5')).toHaveClass('qty-short')  // Oven has none yet
})
