import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { FreightPage } from './FreightPage'

// An Order auto-booked from its notes (0072): an "auto" tag on its Booked card
// and an Undo, which takes the place of Move back to wrapped.
const undoAutoBook = vi.fn()
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const order = (id: string, customer_name: string, over: Record<string, unknown> = {}) =>
  ({ id, customer_name, invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status: 'booked', allocate_on: true, no_pallet: true, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, freight_company: 'Our driver', carrier: null, booked_via: 'manual', rebook_warning: null, lines: [line], ...over })
beforeEach(() => { undoAutoBook.mockReset(); undoAutoBook.mockResolvedValue({ ok: true }) })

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
  useOrderCounts: () => ({ data: { in_progress: 0, wrapped: 0, booked: 2 } }),
  useOrders: (status: string) => ({
    data: status === 'booked'
      ? [order('a1', 'Autoco', { booked_via: 'auto', notes: 'Jamie will take this' }), order('m1', 'Handco')]
      : [],
    isLoading: false,
  }),
  useUndoAutoBook: () => ({ mutateAsync: undoAutoBook, isPending: false }),
}))

async function bookedTab() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: /booked \(2\)/i }))
}
const card = (customer: string) => within(screen.getByText(customer).closest('.card') as HTMLElement)

test('an auto-booked order carries an auto tag and Undo; one booked by hand has neither', async () => {
  await bookedTab()
  expect(card('Autoco').getByText('auto')).toBeInTheDocument()
  expect(card('Autoco').getByText(/booked from the notes/i)).toBeInTheDocument()
  expect(card('Autoco').getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  // Undo is how it goes back to Wrapped.
  expect(card('Autoco').queryByRole('button', { name: /move back to wrapped/i })).toBeNull()
  expect(card('Handco').queryByText('auto')).toBeNull()
  expect(card('Handco').queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(card('Handco').getByRole('button', { name: /move back to wrapped/i })).toBeInTheDocument()
})

test('Undo un-books it', async () => {
  await bookedTab()
  await userEvent.click(card('Autoco').getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(undoAutoBook).toHaveBeenCalledWith({ orderId: 'a1' }))
})

test('an Undo that fails says so', async () => {
  undoAutoBook.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })
  await bookedTab()
  await userEvent.click(card('Autoco').getByRole('button', { name: 'Undo' }))
  expect(await card('Autoco').findByRole('alert')).toHaveTextContent("Couldn't undo. Try again.")
})
