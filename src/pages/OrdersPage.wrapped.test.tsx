import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

// Freight moved to the Freight page; the Orders page is the warehouse's.
const unwrapOrder = vi.fn().mockResolvedValue({ ok: true })
const deleteOrder = vi.fn().mockResolvedValue({ ok: true })
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const order = (id: string, customer_name: string, status: string, created_at: string, over: Record<string, unknown> = {}) =>
  ({ id, customer_name, invoice_number: null, notes: null, created_at, status, allocate_on: true, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, lines: [line], ...over })
// Bookco was booked with nothing known; a test can add more Booked orders.
let booked: ReturnType<typeof order>[] = []
beforeEach(() => { booked = [order('b1', 'Bookco', 'booked', '2026-11-20T00:00:00Z')] })

vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 0, wrapped: 1, booked: 1 } }),
  useOrders: (status: string) => ({
    data: status === 'wrapped' ? [order('w1', 'Wrapco', 'wrapped', '2026-11-21T00:00:00Z')]
      : status === 'booked' ? booked : [],
    isLoading: false,
  }),
  useUnwrapOrder: () => ({ mutateAsync: unwrapOrder, isPending: false }),
  useDeleteOrder: () => ({ mutateAsync: deleteOrder, isPending: false }),
}))

function page() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><OrdersPage /></QueryClientProvider></MemoryRouter>)
}
const card = (customer: string) => screen.getByText(customer).closest('.card') as HTMLElement

test('only In progress and Wrapped tabs; Wrapped counts Booked orders too', () => {
  page()
  const tabs = screen.getByRole('group', { name: /order status/i })
  expect(tabs).toHaveTextContent(/In progress \(0\).*Wrapped \(2\)/)
  expect(within(tabs).queryByRole('button', { name: /booked/i })).toBeNull()
})

test('a Booked order shows under Wrapped, as Wrapped, oldest first', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(2\)/i }))
  const names = screen.getAllByRole('button', { name: /^expand/ }).map((b) => b.getAttribute('aria-label'))
  expect(names).toEqual(['expand Bookco', 'expand Wrapco'])
  expect(within(card('Bookco')).getByText('Wrapped · 90 kg')).toBeInTheDocument()
  expect(screen.queryByText(/Booked ·/)).toBeNull()
})

test('no freight buttons: no Booked, Sent out, Quote freight or Move back to wrapped', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(2\)/i }))
  for (const name of [/^booked$/i, /sent out/i, /send out/i, /quote freight/i, /move back to wrapped/i])
    expect(screen.queryByRole('button', { name })).toBeNull()
})

// A Booked order's move back, past its warning, is in OrdersPage.rebook.test.tsx.
test('a Wrapped order can be moved back to in progress', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(2\)/i }))
  await userEvent.click(within(card('Wrapco')).getByRole('button', { name: /move back to in progress/i }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^move back$/i }))
  await waitFor(() => expect(unwrapOrder).toHaveBeenCalledWith({ orderId: 'w1' }))
})

test('a Wrapped or Booked order can still be deleted', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(2\)/i }))
  await userEvent.click(within(card('Bookco')).getByRole('button', { name: /delete/i }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^delete$/i }))
  await waitFor(() => expect(deleteOrder).toHaveBeenCalledWith({ orderId: 'b1' }))
})

test('a Booked order with a Freight company known carries a Booked tag naming it and the Carrier; none otherwise', async () => {
  booked.push(
    order('b2', 'Parcelco', 'booked', '2026-11-22T00:00:00Z', { freight_company: 'Freight broker 1', carrier: 'Carrier A', booked_via: 'sync' }),
    order('b3', 'Driverco', 'booked', '2026-11-23T00:00:00Z', { freight_company: 'Our driver', booked_via: 'manual' }),
    order('b4', 'Carrierco', 'booked', '2026-11-24T00:00:00Z', { carrier: 'Carrier B', booked_via: 'manual' }),
  )
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(2\)/i }))
  expect(within(card('Parcelco')).getByText('Booked · Freight broker 1 · Carrier A')).toBeInTheDocument()
  expect(within(card('Driverco')).getByText('Booked · Our driver')).toBeInTheDocument()
  // Still Wrapped as far as the warehouse is concerned.
  expect(within(card('Parcelco')).getByText('Wrapped · 90 kg')).toBeInTheDocument()
  for (const customer of ['Bookco', 'Carrierco', 'Wrapco']) expect(within(card(customer)).queryByText(/^Booked/)).toBeNull()
})

test('an Order auto-booked from its notes adds an auto tag, with no Undo here: that is the Freight page\'s', async () => {
  booked.push(order('b5', 'Autoco', 'booked', '2026-11-25T00:00:00Z', { freight_company: 'Our driver', booked_via: 'auto' }))
  booked.push(order('b6', 'Driverco', 'booked', '2026-11-26T00:00:00Z', { freight_company: 'Our driver', booked_via: 'manual' }))
  page()
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(\d\)/i }))
  expect(within(card('Autoco')).getByText('Booked · Our driver')).toBeInTheDocument()
  expect(within(card('Autoco')).getByText('auto')).toBeInTheDocument()
  expect(within(card('Autoco')).queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(within(card('Driverco')).queryByText('auto')).toBeNull()
})
