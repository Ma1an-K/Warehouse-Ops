import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

// The Freight broker 1 sync's marks are tested in ConsignmentMark.test.tsx; here it has found nothing, and reads nothing.
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 2, wrapped: 1, booked: 0 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [
      { id: 'o1', customer_name: 'Acme', invoice_number: 'INV1', notes: null, status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [
          { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 3, qty_allocated: 1, box_weight_kg: 15, is_empty: false },
          { product_id: 'p2', product_name: 'Glass', size_code: '1L', qty_needed: 4, qty_allocated: 4, box_weight_kg: 9, is_empty: false },
          { product_id: 'p3', product_name: 'Oven', size_code: '5L', qty_needed: 5, qty_allocated: 0, box_weight_kg: 15, is_empty: false },
        ] },
      { id: 'o2', customer_name: 'Lantern Bay Motel', invoice_number: '7731', notes: null, status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [
          { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 1, qty_allocated: 1, box_weight_kg: 15, is_empty: false },
        ] },
    ] : [],
    isLoading: false,
  }),
}))

function wrap(ui: React.ReactNode) {
  return <MemoryRouter><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>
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
  const acme = screen.getByText('Acme').closest('.card') as HTMLElement
  expect(within(acme).getByText(/1 of 3/)).toBeInTheDocument()
  expect(within(acme).getByText(/products allocated/)).toBeInTheDocument()
  expect(within(acme).getByText('12')).toBeInTheDocument()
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

// Followed from the dashboard, which links to /orders?order=<id>.
const wrapAt = (ui: React.ReactNode, path: string) =>
  <MemoryRouter initialEntries={[path]}><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>

test('an order named in the URL opens on arrival, without a click', () => {
  render(wrapAt(<OrdersPage />, '/orders?order=o1'))
  expect(screen.getByText(/Floor/)).toBeInTheDocument()
  expect(screen.getByText('1/3')).toBeInTheDocument()
})

test('the opened order can still be collapsed', async () => {
  render(wrapAt(<OrdersPage />, '/orders?order=o1'))
  await userEvent.click(screen.getByRole('button', { name: /expand Acme/i }))
  expect(screen.queryByText(/Floor/)).toBeNull()
})

test('no order in the URL leaves every card shut, as before', () => {
  render(wrapAt(<OrdersPage />, '/orders'))
  expect(screen.queryByText(/Floor/)).toBeNull()
})

test('an id that matches nothing opens nothing rather than erroring', () => {
  render(wrapAt(<OrdersPage />, '/orders?order=does-not-exist'))
  expect(screen.getByText('Acme')).toBeInTheDocument()
  expect(screen.queryByText(/Floor/)).toBeNull()
})

test('search narrows the list by customer name or invoice number', async () => {
  render(wrap(<OrdersPage />))
  const box = screen.getByRole('searchbox', { name: /search orders/i })
  expect(screen.getByText('Acme')).toBeInTheDocument()
  expect(screen.getByText('Lantern Bay Motel')).toBeInTheDocument()

  await userEvent.type(box, 'bay')
  expect(screen.queryByText('Acme')).toBeNull()
  expect(screen.getByText('Lantern Bay Motel')).toBeInTheDocument()

  await userEvent.clear(box)
  await userEvent.type(box, '#INV1')
  expect(screen.getByText('Acme')).toBeInTheDocument()
  expect(screen.queryByText('Lantern Bay Motel')).toBeNull()
})

test('a search that matches nothing says so, and clearing it brings the list back', async () => {
  render(wrap(<OrdersPage />))
  const box = screen.getByRole('searchbox', { name: /search orders/i })
  await userEvent.type(box, 'zzz')
  expect(screen.getByText(/No orders match “zzz”/)).toBeInTheDocument()
  expect(screen.queryByText('Acme')).toBeNull()
  await userEvent.clear(box)
  expect(screen.getByText('Acme')).toBeInTheDocument()
  expect(screen.getByText('Lantern Bay Motel')).toBeInTheDocument()
})
