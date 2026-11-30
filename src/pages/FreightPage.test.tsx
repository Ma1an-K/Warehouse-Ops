import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import type { ReactElement } from 'react'
import { GROUPS } from '../app/nav'
import { AppRoutes } from '../app/routes'
import { FreightPage } from './FreightPage'

type RouteEl = ReactElement<{ path?: string; element?: ReactElement }>

const bookOrder = vi.fn().mockResolvedValue({ ok: true })
const unbookOrder = vi.fn().mockResolvedValue({ ok: true })
const sendOrder = vi.fn().mockResolvedValue({ ok: true })
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const savePallets = vi.fn().mockResolvedValue({ ok: true })
const measuredRow = { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 100 }
const order = (id: string, customer_name: string, status: string, over: Record<string, unknown> = {}) =>
  ({ id, customer_name, invoice_number: null, notes: null, created_at: '2026-11-20T00:00:00Z', status, allocate_on: true, no_pallet: false, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, lines: [line], ...over })
// The warehouse measured Wrapco; nobody has measured Unmeasco; Cartonco is No pallet.
const WRAPPED = [
  order('w1', 'Wrapco', 'wrapped', { freight: { destination: null, pallets: [measuredRow], measured: true, extras: [] } }),
  order('w2', 'Unmeasco', 'wrapped'),
  order('w3', 'Cartonco', 'wrapped', { no_pallet: true }),
  order('w4', 'Draftco', 'wrapped', { freight: { destination: null, pallets: [measuredRow], measured: true, extras: [],
    broker1_draft: { draft_id: 55, courier: 'Carrier A', pickup_at: '2026-12-01T09:00' } } }),
  order('w5', 'Syncco', 'wrapped', { no_pallet: true }),
]
// Bookco is booked with Freight broker 1 and Carrier A for a pickup; Bareco was booked with nothing known.
const BOOKED = [
  order('b1', 'Bookco', 'booked', { freight_company: 'Freight broker 1', carrier: 'Carrier A', booked_via: 'manual',
    freight: { destination: null, pallets: [measuredRow], measured: true, extras: [], booking: { pickup_at: '2026-12-01T09:00' } } }),
  order('b2', 'Bareco', 'booked', { freight_company: null, carrier: null, booked_via: 'manual' }),
]
// The sync's evidence: a consignment it would book Syncco on, collected by Carrier G.
const syncData: { consignments: unknown[]; links: unknown[]; lastRun: null; lastGoodRun: null } =
  { consignments: [], links: [], lastRun: null, lastGoodRun: null }
const SYNC_CONSIGNMENT = {
  carrier: 'broker1', carrier_id: 9001, number: 'MS9001', carrier_consignment_id: null, ref1: '', ref2: '', ref3: '',
  to_name: '', to_suburb: '', to_postcode: '', to_state: '', created_at: '2026-11-24T00:00:00Z', status_id: 3,
  status_name: 'Manifested', status_at: null, left_at: null, delayed: false, cancelled: false, delivered: false, pallet_count: null,
  weight_kg: null, pending_ids: [], is_test: false, carrier_name: 'Carrier G', state: 'suggested',
  decision: { kind: 'mark', reason: 'suggest', candidates: [{ order_ref: 'w5', evidence: null }] },
}
beforeEach(() => { syncData.consignments = []; syncData.links = []; bookOrder.mockClear() })

vi.mock('../lib/freight', async (orig) => ({
  ...(await orig<typeof import('../lib/freight')>()),
  useAddressBook: () => ({ data: [], error: null, isLoading: false }),
  useCustomerDestination: () => ({ data: undefined }),
  useSaveOrderFreight: () => ({ mutateAsync: vi.fn().mockResolvedValue({ ok: true }) }),
}))
// Out for delivery is tested in FreightPage.out.test.tsx.
vi.mock('../lib/shipments', async (orig) => ({
  ...(await orig<typeof import('../lib/shipments')>()),
  useOutForDelivery: () => ({ data: [], isLoading: false }),
  useMarkDelivered: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
// The sync's marks are tested in ConsignmentMark.test.tsx and its panel in FreightSyncPanel.test.tsx.
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: syncData }),
}))
vi.mock('./FreightSyncPanel', () => ({ FreightSyncPanel: () => <p>sync panel</p> }))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 1, booked: 1 } }),
  useOrders: (status: string) => ({
    data: status === 'wrapped' ? WRAPPED : status === 'booked' ? BOOKED
      : [order('i1', 'Packco', 'in_progress')],
    isLoading: false,
  }),
  useBookOrder: () => ({ mutateAsync: bookOrder, isPending: false }),
  useUnbookOrder: () => ({ mutateAsync: unbookOrder, isPending: false }),
  useSendOrder: () => ({ mutateAsync: sendOrder, isPending: false }),
  useSaveOrderPallets: () => ({ mutateAsync: savePallets, isPending: false }),
  useSetNoPallet: () => ({ mutateAsync: vi.fn().mockResolvedValue({ ok: true }), isPending: false }),
}))
const card = (customer: string) => within(screen.getByText(customer).closest('.card') as HTMLElement)

function page() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
}

test('Wrapped, Booked and Out for delivery tabs with their counts, opening on Wrapped', () => {
  page()
  const tabs = screen.getByRole('group', { name: /freight status/i })
  expect(tabs).toHaveTextContent(/Wrapped \(1\).*Booked \(1\).*Out for delivery \(0\)/)
  expect(within(tabs).queryByRole('button', { name: /in progress/i })).toBeNull()
  expect(screen.getByRole('button', { name: /wrapped \(1\)/i })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Wrapco')).toBeInTheDocument()
  expect(screen.queryByText('Bookco')).toBeNull()
  // In-progress orders are the warehouse's, unless the sync has found a booking for one.
  expect(screen.queryByText('Packco')).toBeNull()
  expect(screen.getByText('sync panel')).toBeInTheDocument()
})

test('a Measured order is quoted and booked, not sent out or deleted; the quote opens with the warehouse rows', async () => {
  page()
  const c = card('Wrapco')
  expect(c.getByLabelText('pallets')).toHaveTextContent('Measured · 1 pallet')
  expect(c.queryByRole('button', { name: /sent out/i })).toBeNull()
  expect(c.queryByRole('button', { name: /delete/i })).toBeNull()
  expect(c.queryByRole('button', { name: /^measure/i })).toBeNull()
  expect(screen.queryByRole('form', { name: /freight quote/i })).toBeNull()
  await userEvent.click(c.getByRole('button', { name: /quote freight/i }))
  expect(screen.getByRole('form', { name: /freight quote/i })).toBeInTheDocument()
  expect(screen.getByLabelText('Pallet 1 height in cm')).toHaveValue(100)
  // 90 kg of goods and a 117 x 117 pallet's usual 20 kg.
  expect(screen.getByLabelText('Pallet 1 weight in kg')).toHaveValue(110)
  await userEvent.click(c.getByRole('button', { name: /^booked$/i }))
  // Nothing knows who is collecting Wrapco: the popup opens empty and books without.
  const popup = within(screen.getByRole('dialog', { name: 'Booked' }))
  expect(popup.getByLabelText('Carrier')).toHaveValue('')
  await userEvent.click(popup.getByRole('button', { name: 'Booked' }))
  await waitFor(() => expect(bookOrder).toHaveBeenCalledWith({ orderId: 'w1', freightCompany: null, carrier: '' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Booked' })).toBeNull())
})

test("the Booked popup opens with the Freight broker 1 draft's courier, and books with what is chosen", async () => {
  page()
  await userEvent.click(card('Draftco').getByRole('button', { name: /^booked$/i }))
  const popup = within(screen.getByRole('dialog', { name: 'Booked' }))
  expect(popup.getByRole('radio', { name: 'Freight broker 1' })).toBeChecked()
  expect(popup.getByLabelText('Carrier')).toHaveValue('Carrier A')
  await userEvent.click(popup.getByRole('button', { name: 'Booked' }))
  await waitFor(() => expect(bookOrder).toHaveBeenCalledWith({ orderId: 'w4', freightCompany: 'Freight broker 1', carrier: 'Carrier A' }))
})

test('the Booked popup opens with what the Freight broker 1 sync saw for a No pallet order', async () => {
  syncData.consignments = [SYNC_CONSIGNMENT]
  page()
  await userEvent.click(card('Syncco').getByRole('button', { name: /^booked$/i }))
  const popup = within(screen.getByRole('dialog', { name: 'Booked' }))
  expect(popup.getByRole('radio', { name: 'Freight broker 1' })).toBeChecked()
  expect(popup.getByLabelText('Carrier')).toHaveValue('Carrier G')
})

test('Our driver books in one choice, and a refused booking says so and stays open', async () => {
  page()
  bookOrder.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })
  await userEvent.click(card('Cartonco').getByRole('button', { name: /^booked$/i }))
  const popup = within(screen.getByRole('dialog', { name: 'Booked' }))
  await userEvent.click(popup.getByRole('radio', { name: 'Our driver' }))
  await userEvent.click(popup.getByRole('button', { name: 'Booked' }))
  await waitFor(() => expect(bookOrder).toHaveBeenCalledWith({ orderId: 'w3', freightCompany: 'Our driver', carrier: '' }))
  expect(await popup.findByRole('alert')).toHaveTextContent("Couldn't book")
  await userEvent.click(popup.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog', { name: 'Booked' })).toBeNull()
})

test('a Booked card shows its Freight company, Carrier and planned pickup when known', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /booked \(1\)/i }))
  expect(card('Bookco').getByLabelText('booking')).toHaveTextContent('Freight broker 1 · Carrier A · Pickup Tue 1 Dec 9:00am')
  expect(card('Bareco').queryByLabelText('booking')).toBeNull()
})

// Ticket #16: Bookco's pickup was planned for Tuesday 1 December.
describe('a missed pickup', () => {
  afterEach(() => { vi.useRealTimers(); syncData.links = [] })
  const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }
  const PICKED_UP = { ...SYNC_CONSIGNMENT, status_id: 15, status_name: 'Picked Up', left_at: '2026-11-30T23:10:00Z', state: 'matched', decision: { kind: 'none' } }
  async function bookedTab() {
    page()
    await userEvent.click(screen.getByRole('button', { name: /booked \(1\)/i }))
  }

  test('is highlighted from the Melbourne day after the planned pickup when no pickup has been seen', async () => {
    at('2026-12-01T13:00:00Z') // midnight starting Wednesday 2 December in Melbourne
    await bookedTab()
    expect(card('Bookco').getByLabelText('missed pickup')).toHaveTextContent('No pickup seen')
    expect(screen.getByText('Bookco').closest('.card')).toHaveAttribute('data-warn', 'true')
    // No planned pickup, nothing to miss.
    expect(card('Bareco').queryByLabelText('missed pickup')).toBeNull()
    expect(screen.getByText('Bareco').closest('.card')).not.toHaveAttribute('data-warn', 'true')
  })

  test('is not highlighted on the pickup day itself', async () => {
    at('2026-12-01T12:59:00Z') // 11:59pm Tuesday in Melbourne
    await bookedTab()
    expect(card('Bookco').queryByLabelText('missed pickup')).toBeNull()
  })

  test('is not highlighted once the sync has seen its linked consignment picked up', async () => {
    at('2026-12-02T01:00:00Z')
    syncData.consignments = [PICKED_UP]
    syncData.links = [{ carrier: 'broker1', carrier_id: 9001, order_ref: 'b1', kind: 'auto', applied: 'booked', evidence: null }]
    await bookedTab()
    expect(card('Bookco').queryByLabelText('missed pickup')).toBeNull()
  })
})

test('a Not measured order cannot be quoted until it is measured here', async () => {
  page()
  const c = card('Unmeasco')
  expect(c.getByLabelText('pallets')).toHaveTextContent('Not measured')
  const quote = c.getByRole('button', { name: /quote freight/i })
  expect(quote).toBeDisabled()
  await userEvent.click(quote)
  expect(screen.queryByRole('form', { name: /freight quote/i })).toBeNull()
  await userEvent.click(c.getByRole('button', { name: 'Measure' }))
  await userEvent.keyboard('120{Tab}80{Tab}90{Enter}')
  await waitFor(() => expect(savePallets).toHaveBeenCalledWith({ orderId: 'w2', pallets: [{ type: 'plain', length_cm: 120, width_cm: 80, height_cm: 90 }] }))
})

test('a No pallet order has a No pallet tag and no Measure or Quote freight, but can still be booked', () => {
  page()
  const c = card('Cartonco')
  expect(c.getByLabelText('pallets')).toHaveTextContent('No pallet')
  expect(c.queryByRole('button', { name: /quote freight/i })).toBeNull()
  expect(c.queryByRole('button', { name: 'Measure' })).toBeNull()
  expect(c.getByRole('button', { name: /^booked$/i })).toBeInTheDocument()
})

test('a Booked order is sent out, with a confirm, or moved back to wrapped', async () => {
  page()
  await userEvent.click(screen.getByRole('button', { name: /booked \(1\)/i }))
  expect(card('Bookco').getByText('Booked · 90 kg')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /quote freight/i })).toBeNull()
  await userEvent.click(card('Bookco').getByRole('button', { name: /move back to wrapped/i }))
  await userEvent.click(screen.getByRole('button', { name: /^move back$/i }))
  await waitFor(() => expect(unbookOrder).toHaveBeenCalledWith({ orderId: 'b1' }))

  await userEvent.click(card('Bookco').getByRole('button', { name: /^sent out$/i }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent("It leaves the Orders page and counts as sold. This can't be undone.")
  expect(sendOrder).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: /sent out/i }))
  await waitFor(() => expect(sendOrder).toHaveBeenCalledWith({ orderId: 'b1' }))
})

describe('a refused Sent out or Move back to wrapped', () => {
  async function confirmOn(button: RegExp, confirm: RegExp, title: string) {
    page()
    await userEvent.click(screen.getByRole('button', { name: /booked \(1\)/i }))
    await userEvent.click(card('Bookco').getByRole('button', { name: button }))
    const dialog = within(screen.getByRole('dialog', { name: title }))
    await userEvent.click(dialog.getByRole('button', { name: confirm }))
    return dialog
  }

  test.each([
    ['refused', () => sendOrder.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })],
    ['failed', () => sendOrder.mockRejectedValueOnce(new Error('offline'))],
  ])('Sent out %s says so and stays open', async (_, fail) => {
    fail()
    const dialog = await confirmOn(/^sent out$/i, /^sent out$/i, 'Sent out')
    expect(await dialog.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.")
    expect(screen.getByRole('dialog', { name: 'Sent out' })).toBeInTheDocument()
    // Trying again clears it, and a good answer closes the confirm.
    await userEvent.click(dialog.getByRole('button', { name: /^sent out$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sent out' })).toBeNull())
  })

  test.each([
    ['refused', () => unbookOrder.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })],
    ['failed', () => unbookOrder.mockRejectedValueOnce(new Error('offline'))],
  ])('Move back to wrapped %s says so and stays open', async (_, fail) => {
    fail()
    const dialog = await confirmOn(/move back to wrapped/i, /^move back$/i, 'Move back to wrapped')
    expect(await dialog.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.")
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Move back to wrapped' })).toBeNull()
    // Opened again, the old error is gone.
    await userEvent.click(card('Bookco').getByRole('button', { name: /move back to wrapped/i }))
    expect(within(screen.getByRole('dialog', { name: 'Move back to wrapped' })).queryByRole('alert')).toBeNull()
  })
})

test('search narrows the tab by customer', async () => {
  page()
  await userEvent.type(screen.getByRole('searchbox', { name: /search freight/i }), 'zzz')
  expect(screen.queryByText('Wrapco')).toBeNull()
  expect(screen.queryByText('Unmeasco')).toBeNull()
  expect(screen.getByText(/No orders match “zzz”/)).toBeInTheDocument()
})

test('a Freight item sits next to Orders in the menu, and neither it nor the route is role-gated', () => {
  // Asserted as data, like the admin-only pages: every staff member gets both.
  const orders = GROUPS.find((g) => g.heading === 'Orders')!
  const i = orders.items.findIndex((x) => x.to === '/orders')
  expect(orders.items[i + 1]).toMatchObject({ to: '/freight', label: 'Freight' })
  expect(orders.items[i + 1].adminOnly).toBeFalsy()

  // AppRoutes holds no hooks, so it can be called for its element tree.
  const tree = AppRoutes() as ReactElement<{ children: RouteEl[] }>
  const route = tree.props.children.find((c) => c.props.path === '/freight')
  expect(route!.props.element!.type).toBe(FreightPage)
})
