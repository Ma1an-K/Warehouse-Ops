import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { FreightPage } from './FreightPage'

// Out for delivery (0073): the shipments Sent out pallet Orders leave behind,
// until they are Delivered and three days beyond.
const markDelivered = vi.fn()
const shipment = (source_id: string, customer_name: string, over: Record<string, unknown> = {}) => ({
  source_id, customer_name, invoice_number: null, freight_company: null, carrier: null, consignment: null,
  sent_at: '2026-11-27T05:00:00Z', picked_up_at: null, status_name: null, status_at: null,
  delivered_at: null, delivered_how: null, ...over,
})
// Today is Sunday 29 November 2026 in Melbourne.
const NOW = new Date('2026-11-29T01:00:00Z')
const SHIPMENTS = [
  // Picked up by the carrier Tuesday 24 Nov (Melbourne), five days ago; sent out the day before.
  shipment('s1', 'Vale Street', { invoice_number: 'INV-7731', freight_company: 'Freight broker 1', carrier: 'Carrier A',
    consignment: 'MS9001', sent_at: '2026-11-23T05:00:00Z', picked_up_at: '2026-11-24T03:15:24Z', status_name: 'Picked Up', status_at: '2026-11-24T03:15:24Z' }),
  // No pickup scan: counted from Sent out, Saturday 21 Nov, eight days ago.
  shipment('s2', 'Capco', { invoice_number: 'INV-2', freight_company: 'Freight broker 3', sent_at: '2026-11-21T02:00:00Z' }),
  // Delivered Friday, still shown for three days.
  shipment('s3', 'Doneco', { freight_company: 'Freight broker 2', consignment: '88123', delivered_at: '2026-11-27T04:00:00Z', delivered_how: 'manual' }),
  // Freight broker 1 said Complete on Thursday morning, so the sync marked it Delivered (ticket #16).
  shipment('s4', 'Ellery & Sons', { freight_company: 'Freight broker 1', carrier: 'Carrier G', consignment: 'MS71831204',
    sent_at: '2026-11-22T21:54:45Z', picked_up_at: '2026-11-22T21:54:45Z', status_name: 'Complete', status_at: '2026-11-25T23:43:22Z',
    delivered_at: '2026-11-25T23:43:22Z', delivered_how: 'tracking' }),
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  markDelivered.mockReset(); markDelivered.mockResolvedValue({ ok: true })
})
afterEach(() => { vi.useRealTimers() })

vi.mock('../lib/shipments', async (orig) => ({
  ...(await orig<typeof import('../lib/shipments')>()),
  useOutForDelivery: () => ({ data: SHIPMENTS, isLoading: false }),
  useMarkDelivered: () => ({ mutateAsync: markDelivered, isPending: false }),
}))
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('./FreightSyncPanel', () => ({ FreightSyncPanel: () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 0, wrapped: 0, booked: 0 } }),
  useOrders: () => ({ data: [], isLoading: false }),
}))

async function outTab() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: /out for delivery/i }))
}
const card = (customer: string) => within(screen.getByLabelText(`shipment ${customer}`))

test('an Out for delivery tab counts the shipments still out', () => {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
  expect(screen.getByRole('group', { name: /freight status/i })).toHaveTextContent(/Wrapped \(0\).*Booked \(0\).*Out for delivery \(2\)/)
  expect(screen.queryByText('Vale Street')).toBeNull()
})

test('a card shows customer, invoice, Freight company and Carrier, consignment, pickup day and days out from the pickup', async () => {
  await outTab()
  const c = card('Vale Street')
  expect(c.getByText('#INV-7731')).toBeInTheDocument()
  expect(c.getByLabelText('freight company')).toHaveTextContent('Freight broker 1 · Carrier A')
  expect(c.getByLabelText('consignment')).toHaveTextContent('MS9001')
  expect(c.getByLabelText('picked up')).toHaveTextContent('Tue 24 Nov')
  expect(c.getByLabelText('carrier status')).toHaveTextContent('Picked Up · Tue 24 Nov 2:15pm')
  expect(c.getByLabelText('days out')).toHaveTextContent('5 days out')
  expect(c.getByLabelText('days out')).toHaveAttribute('data-late', 'false')
})

test('with no pickup seen, days out counts from Sent out, and 7 or more is highlighted', async () => {
  await outTab()
  const c = card('Capco')
  expect(c.getByLabelText('picked up')).toHaveTextContent('Sat 21 Nov')
  expect(c.getByLabelText('days out')).toHaveTextContent('8 days out')
  expect(c.getByLabelText('days out')).toHaveAttribute('data-late', 'true')
  expect(c.queryByLabelText('consignment')).toBeNull()
})

test('a Delivered shipment is marked Delivered, with no button', async () => {
  await outTab()
  const c = card('Doneco')
  expect(c.getByText('Delivered Fri 27 Nov')).toBeInTheDocument()
  expect(c.queryByLabelText('days out')).toBeNull()
  expect(c.queryByRole('button', { name: 'Delivered' })).toBeNull()
})

test('search matches customer, invoice and consignment number', async () => {
  await outTab()
  const search = screen.getByRole('searchbox', { name: /search freight/i })
  expect(search).toHaveAttribute('placeholder', expect.stringMatching(/consignment/))
  await userEvent.type(search, 'ms9001')
  expect(screen.getByText('Vale Street')).toBeInTheDocument()
  expect(screen.queryByText('Capco')).toBeNull()
  await userEvent.clear(search); await userEvent.type(search, '#inv-2')
  expect(screen.getByText('Capco')).toBeInTheDocument()
  expect(screen.queryByText('Vale Street')).toBeNull()
  await userEvent.clear(search); await userEvent.type(search, 'done')
  expect(screen.getByText('Doneco')).toBeInTheDocument()
  expect(screen.queryByText('Capco')).toBeNull()
  await userEvent.clear(search); await userEvent.type(search, 'zzz')
  expect(screen.getByText(/Nothing matches “zzz”/)).toBeInTheDocument()
})

test('Delivered asks first, then marks the shipment; a failure says so and stays open', async () => {
  await outTab()
  await userEvent.click(card('Capco').getByRole('button', { name: 'Delivered' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Delivered' }))
  expect(markDelivered).not.toHaveBeenCalled()
  markDelivered.mockResolvedValueOnce({ ok: false, error_code: 'NOT_FOUND' })
  await userEvent.click(dialog.getByRole('button', { name: 'Delivered' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent("Couldn't save")
  await userEvent.click(dialog.getByRole('button', { name: 'Delivered' }))
  await waitFor(() => expect(markDelivered).toHaveBeenLastCalledWith({ sourceId: 's2' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delivered' })).toBeNull())
})

test('a shipment with no linked consignment says it has no tracking', async () => {
  await outTab()
  expect(card('Capco').getByLabelText('carrier status')).toHaveTextContent('No tracking')
  expect(card('Doneco').getByLabelText('carrier status')).toHaveTextContent('No tracking')
})

test('a shipment Delivered by tracking shows Complete and when, with no Delivered button', async () => {
  await outTab()
  const c = card('Ellery & Sons')
  expect(c.getByText('Delivered Thu 26 Nov')).toBeInTheDocument()
  expect(c.getByLabelText('carrier status')).toHaveTextContent('Complete · Thu 26 Nov 10:43am')
  expect(c.queryByRole('button', { name: 'Delivered' })).toBeNull()
})

test('the status filter narrows the tab to one carrier status, or to No tracking, with the search', async () => {
  await outTab()
  const filter = screen.getByRole('combobox', { name: /filter by status/i })
  // Every status on the tab, A to Z, then No tracking.
  expect(within(filter).getAllByRole('option').map((o) => o.textContent)).toEqual(['All statuses', 'Complete', 'Picked Up', 'No tracking'])

  await userEvent.selectOptions(filter, 'Picked Up')
  expect(screen.getByText('Vale Street')).toBeInTheDocument()
  expect(screen.queryByText('Capco')).toBeNull()
  expect(screen.queryByText('Ellery & Sons')).toBeNull()

  await userEvent.selectOptions(filter, 'No tracking')
  expect(screen.getByText('Capco')).toBeInTheDocument()
  expect(screen.getByText('Doneco')).toBeInTheDocument()
  expect(screen.queryByText('Vale Street')).toBeNull()

  // With the search too: no tracking and "elle" is nobody.
  await userEvent.type(screen.getByRole('searchbox', { name: /search freight/i }), 'elle')
  expect(screen.getByText(/Nothing matches/)).toBeInTheDocument()
  await userEvent.selectOptions(filter, 'All statuses')
  expect(screen.getByText('Ellery & Sons')).toBeInTheDocument()
})

test('the status filter shows only on Out for delivery', () => {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
  expect(screen.queryByRole('combobox', { name: /filter by status/i })).toBeNull()
})
