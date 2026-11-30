import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

// Moving a Booked Order back to in progress: the warning, Move back anyway,
// and the Rebook warning it leaves on the Order.
const unwrapOrder = vi.fn()
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const order = (id: string, customer_name: string, status: string, over: Record<string, unknown> = {}) =>
  ({ id, customer_name, invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status, allocate_on: true, no_pallet: true, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null, lines: [line], ...over })
const WARNING = { freight_company: 'Freight broker 1', carrier: 'Carrier A', consignment: null }
beforeEach(() => { unwrapOrder.mockReset(); unwrapOrder.mockResolvedValue({ ok: true }) })

vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 2, booked: 1 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [order('i1', 'Backco', 'in_progress', { rebook_warning: WARNING })]
      : status === 'wrapped' ? [order('w1', 'Wrapco', 'wrapped'), order('w2', 'Rewrapco', 'wrapped', { rebook_warning: { ...WARNING, consignment: 'MS9001' } })]
      : [order('b1', 'Bookco', 'booked', { freight_company: 'Freight broker 1', carrier: 'Carrier A', booked_via: 'manual' })],
    isLoading: false,
  }),
  useUnwrapOrder: () => ({ mutateAsync: unwrapOrder, isPending: false }),
}))

function page() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><OrdersPage /></QueryClientProvider></MemoryRouter>)
}
const card = (customer: string) => within(screen.getByText(customer).closest('.card') as HTMLElement)
const WARNING_TEXT = 'Freight has booked this order. Moving it back un-books it in the app only; the booking with the carrier is not cancelled. Tell the Freight manager.'

test('moving a Booked order back warns about the booking and takes Move back anyway', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(3\)/i }))
  await userEvent.click(card('Bookco').getByRole('button', { name: /move back to in progress/i }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText(WARNING_TEXT)).toBeInTheDocument()
  // The safe answer has the focus.
  expect(dialog.getByRole('button', { name: /cancel/i })).toHaveFocus()
  await userEvent.click(dialog.getByRole('button', { name: 'Move back anyway' }))
  await waitFor(() => expect(unwrapOrder).toHaveBeenCalledWith({ orderId: 'b1', booked: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('cancelling the warning moves nothing', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(3\)/i }))
  await userEvent.click(card('Bookco').getByRole('button', { name: /move back to in progress/i }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /cancel/i }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(unwrapOrder).not.toHaveBeenCalled()
})

test('moving a Wrapped order back has no warning', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(3\)/i }))
  await userEvent.click(card('Wrapco').getByRole('button', { name: /move back to in progress/i }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByText(/freight has booked this order/i)).toBeNull()
  await userEvent.click(dialog.getByRole('button', { name: /^move back$/i }))
  await waitFor(() => expect(unwrapOrder).toHaveBeenCalledWith({ orderId: 'w1' }))
})

test('an order Booked while the page still showed it Wrapped is not un-booked: the warning is asked for', async () => {
  unwrapOrder.mockResolvedValueOnce({ ok: false, error_code: 'BOOKED' })
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(3\)/i }))
  await userEvent.click(card('Wrapco').getByRole('button', { name: /move back to in progress/i }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^move back$/i }))
  const dialog = within(await screen.findByRole('dialog', { name: /move back to in progress/i }))
  expect(await dialog.findByText(WARNING_TEXT)).toBeInTheDocument()
  await userEvent.click(dialog.getByRole('button', { name: 'Move back anyway' }))
  await waitFor(() => expect(unwrapOrder).toHaveBeenLastCalledWith({ orderId: 'w1', booked: true }))
})

test('the Rebook warning shows in red on an order moved back, in progress and wrapped again', async () => {
  page()
  expect(card('Backco').getByText('Was booked with Freight broker 1 · Carrier A, cancel and rebook')).toHaveClass('badge-danger')
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(3\)/i }))
  expect(card('Rewrapco').getByText('Was booked with Freight broker 1 · Carrier A · MS9001, cancel and rebook')).toBeInTheDocument()
  expect(card('Wrapco').queryByText(/cancel and rebook/)).toBeNull()
  // Clearing it is the Freight manager's, on the Freight page.
  expect(card('Rewrapco').queryByRole('button', { name: /ignore/i })).toBeNull()
})
