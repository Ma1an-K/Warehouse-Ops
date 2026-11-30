import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { FreightPage } from './FreightPage'

// The Rebook warning on the Freight page: on an Order wrapped again, and on one
// still in progress after being moved back, with I've cancelled it and Ignore.
const clearWarning = vi.fn()
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const order = (id: string, customer_name: string, status: string, over: Record<string, unknown> = {}) =>
  ({ id, customer_name, invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status, allocate_on: true, no_pallet: true, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null, lines: [line], ...over })
beforeEach(() => { clearWarning.mockReset(); clearWarning.mockResolvedValue({ ok: true }) })

// Out for delivery is tested in FreightPage.out.test.tsx.
vi.mock('../lib/shipments', async (orig) => ({
  ...(await orig<typeof import('../lib/shipments')>()),
  useOutForDelivery: () => ({ data: [], isLoading: false }),
  useMarkDelivered: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('./FreightSyncPanel', () => ({ FreightSyncPanel: () => null }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 2, wrapped: 2, booked: 0 } }),
  useOrders: (status: string) => ({
    data: status === 'wrapped'
      ? [order('w1', 'Rewrapco', 'wrapped', { rebook_warning: { freight_company: 'Freight broker 1', carrier: 'Carrier A', consignment: 'MS9001' } }), order('w2', 'Wrapco', 'wrapped')]
      : status === 'in_progress'
        ? [order('i1', 'Backco', 'in_progress', { rebook_warning: { freight_company: 'Our driver', carrier: null, consignment: null } }), order('i2', 'Packco', 'in_progress')]
        : [],
    isLoading: false,
  }),
  useClearRebookWarning: () => ({ mutateAsync: clearWarning, isPending: false }),
}))

function page() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
}
const card = (customer: string) => within(screen.getByText(customer).closest('.card') as HTMLElement)

test('a Wrapped order moved back after booking carries its Rebook warning', () => {
  page()
  expect(card('Rewrapco').getByText('Was booked with Freight broker 1 · Carrier A · MS9001, cancel and rebook')).toHaveClass('badge-danger')
  expect(card('Wrapco').queryByText(/cancel and rebook/)).toBeNull()
  expect(card('Wrapco').queryByRole('button', { name: /ignore/i })).toBeNull()
})

test('an order still in progress after being moved back is listed under Wrapped, with its warning', () => {
  page()
  const section = within(screen.getByRole('region', { name: /moved back after booking/i }))
  expect(section.getByText('Backco')).toBeInTheDocument()
  expect(section.getByText('Was booked with Our driver, cancel and rebook')).toBeInTheDocument()
  // An ordinary in-progress order is the warehouse's, not Freight's.
  expect(screen.queryByText('Packco')).toBeNull()
})

test("I've cancelled it and Ignore clear the warning", async () => {
  page()
  await userEvent.click(card('Rewrapco').getByRole('button', { name: "I've cancelled it" }))
  await waitFor(() => expect(clearWarning).toHaveBeenCalledWith({ orderId: 'w1', how: 'cancelled' }))
  await userEvent.click(card('Backco').getByRole('button', { name: 'Ignore' }))
  await waitFor(() => expect(clearWarning).toHaveBeenLastCalledWith({ orderId: 'i1', how: 'ignored' }))
})

test('a clear that fails says so', async () => {
  clearWarning.mockResolvedValueOnce({ ok: false, error_code: 'NOT_FOUND' })
  page()
  await userEvent.click(card('Rewrapco').getByRole('button', { name: 'Ignore' }))
  expect(await card('Rewrapco').findByRole('alert')).toHaveTextContent("Couldn't save. Try again.")
})
