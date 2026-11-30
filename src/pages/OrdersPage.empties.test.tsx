import { render, screen } from '@testing-library/react'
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
vi.mock('../lib/stock', () => ({ useStock: () => ({
  data: [{ product_id: 'p1', product_name: 'Heavy Duty Solvent', size_code: '5L', quantity: 2 }],
}) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 0, booked: 0 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [{
      id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1', notes: null,
      created_at: '2026-01-01T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 60,
      lines: [
        { product_id: 'p1', product_name: 'Heavy Duty Solvent', size_code: '5L', qty_needed: 6, qty_allocated: 1, box_weight_kg: 15, is_empty: false },
        { product_id: 'p2', product_name: 'Toilet Bowl Gel', size_code: '750ml', qty_needed: 15, qty_allocated: 15, box_weight_kg: 7, is_empty: true },
      ],
    }] : [],
    isLoading: false,
  }),
}))

const wrap = (ui: React.ReactNode) =>
  <MemoryRouter><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>

test('an empty line reads as "<product> Empty" with a unit count, not a fraction', async () => {
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand Kingsmere Supply Partners/i }))
  // name and size sit in separate spans so the size can be muted
  expect(screen.getByText(/Toilet Bowl Gel Empty/)).toBeInTheDocument()
  expect(screen.getByText('· 750ml')).toBeInTheDocument()
  expect(screen.getByText('15 units')).toBeInTheDocument()
  expect(screen.queryByText('15/15')).toBeNull()
  // the stocked line keeps its fraction
  expect(screen.getByText('1/6')).toBeInTheDocument()
})

test('the box total excludes empties but the allocated-products count includes them', () => {
  render(wrap(<OrdersPage />))
  // 6 boxes from the stocked line only; the empty line's 15 bottles are not boxes
  expect(screen.getByText(/1 of 2/)).toBeInTheDocument()
  expect(screen.getByText('6')).toBeInTheDocument()
})

test('a short line on an in-progress card offers Manufacture, full and empty lines do not', async () => {
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand Kingsmere Supply Partners/i }))
  // Heavy Duty Solvent is 1/6 → short by 5
  expect(screen.getByRole('button', { name: /manufacture 5/i })).toBeInTheDocument()
  // the empty line is always complete, so it must not offer one
  expect(screen.queryByRole('button', { name: /manufacture 15/i })).toBeNull()
})

test('a short line offers Allocate only while live stock has boxes for it', async () => {
  render(wrap(<OrdersPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand Kingsmere Supply Partners/i }))
  // Heavy Duty Solvent is 1/6 with 2 on the shelf
  expect(screen.getByRole('button', { name: /allocate from stock 2/i })).toBeInTheDocument()
  // the empty line is complete and never stocked, so it offers neither action
  expect(screen.queryByRole('button', { name: /allocate from stock 15/i })).toBeNull()
})
