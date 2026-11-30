import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

// What a Wrapped Order is going out on, on its card: No pallet, Not measured or
// Measured, a Chep tag, and the one pallet button.
const savePallets = vi.hoisted(() => vi.fn())
const setNoPallet = vi.hoisted(() => vi.fn())
const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
const plain = { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 }
const chep = { type: 'chep', length_cm: 120, width_cm: 80, height_cm: 90 }
const freight = (pallets: unknown[], measured: boolean) => ({ destination: null, pallets, measured, extras: [] })
const order = (id: string, customer_name: string, over: Record<string, unknown>) => ({
  id, customer_name, invoice_number: null, notes: null, created_at: `2026-11-2${id.length}T00:00:00Z`, status: 'wrapped', allocate_on: true,
  no_pallet: false, weight_kg: 90, freight: null, ship_to: null, purchase_order: null, lines: [line], ...over,
})
const WRAPPED = [
  order('a', 'Later Co', {}),
  order('bb', 'Carton Co', { no_pallet: true, freight: freight([plain], true) }),
  order('ccc', 'Measured Co', { freight: freight([plain, chep], true) }),
  order('dddd', 'Half Co', { freight: freight([{ type: 'plain', length_cm: 117 }], false) }),
]
const BOOKED = [order('eeeee', 'Booked Co', { status: 'booked' })]

vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 0, wrapped: 4, booked: 1 } }),
  useOrders: (status: string) => ({ data: status === 'wrapped' ? WRAPPED : status === 'booked' ? BOOKED : [], isLoading: false }),
  useSaveOrderPallets: () => ({ mutateAsync: savePallets, isPending: false }),
  useSetNoPallet: () => ({ mutateAsync: setNoPallet, isPending: false }),
}))

beforeEach(() => {
  savePallets.mockReset().mockResolvedValue({ ok: true })
  setNoPallet.mockReset().mockResolvedValue({ ok: true })
})

async function page() {
  render(<MemoryRouter><QueryClientProvider client={queryClient}><OrdersPage /></QueryClientProvider></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: /wrapped \(5\)/i }))
}
const card = (customer: string) => screen.getByText(customer).closest('.card') as HTMLElement
const tags = (customer: string) => within(card(customer)).getByLabelText('pallets').textContent

test('each Wrapped Order says what it is going out on', async () => {
  await page()
  expect(tags('Later Co')).toBe('Not measured')
  expect(tags('Half Co')).toBe('Not measured')
  expect(tags('Carton Co')).toBe('No pallet')
  expect(tags('Measured Co')).toBe('Measured · 2 palletsChep')
})

test('Not measured shows Measure; measuring saves the rows', async () => {
  await page()
  await userEvent.click(within(card('Later Co')).getByRole('button', { name: 'Measure' }))
  const form = screen.getByRole('dialog', { name: 'Measure pallets' })
  expect(within(form).queryByRole('button', { name: 'Measure later' })).toBeNull()
  await userEvent.keyboard('117{Tab}117{Tab}140{Enter}')
  await waitFor(() => expect(savePallets).toHaveBeenCalledWith({ orderId: 'a', pallets: [plain] }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a part-measured Order opens with what was saved', async () => {
  await page()
  await userEvent.click(within(card('Half Co')).getByRole('button', { name: 'Measure' }))
  expect(screen.getByLabelText('Pallet 1 length in cm')).toHaveValue('117')
  expect(screen.getByLabelText('Pallet 1 width in cm')).toHaveValue('')
})

test('a Measured Order can be corrected', async () => {
  await page()
  expect(within(card('Measured Co')).queryByRole('button', { name: 'Measure' })).toBeNull()
  await userEvent.click(within(card('Measured Co')).getByRole('button', { name: 'Measurements' }))
  expect(screen.getByLabelText('Pallet 2 type')).toHaveValue('chep')
  await userEvent.clear(screen.getByLabelText('Pallet 2 height in cm'))
  await userEvent.type(screen.getByLabelText('Pallet 2 height in cm'), '95{Enter}')
  await waitFor(() => expect(savePallets).toHaveBeenCalledWith({ orderId: 'ccc', pallets: [plain, { ...chep, height_cm: 95 }] }))
})

test('a pallet Order can be changed to No pallet while Wrapped', async () => {
  await page()
  await userEvent.click(within(card('Later Co')).getByRole('button', { name: 'Measure' }))
  await userEvent.click(screen.getByRole('button', { name: 'No pallet' }))
  await waitFor(() => expect(setNoPallet).toHaveBeenCalledWith({ orderId: 'a', noPallet: true }))
})

test('a No pallet Order has no Measure button, and can be put back on a pallet, measured now or later', async () => {
  await page()
  const c = within(card('Carton Co'))
  expect(c.queryByRole('button', { name: 'Measure' })).toBeNull()
  await userEvent.click(c.getByRole('button', { name: 'On a pallet' }))
  await userEvent.click(within(screen.getByRole('dialog', { name: 'On a pallet' })).getByRole('button', { name: 'Measure later' }))
  await waitFor(() => expect(savePallets).toHaveBeenCalledWith({ orderId: 'bb', pallets: [] }))
})

test('a save that fails says so and keeps the form open', async () => {
  savePallets.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })
  await page()
  await userEvent.click(within(card('Later Co')).getByRole('button', { name: 'Measure' }))
  await userEvent.keyboard('117{Tab}117{Tab}140{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.")
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('a Booked Order shows its tag but no pallet button', async () => {
  await page()
  expect(tags('Booked Co')).toBe('Not measured')
  expect(within(card('Booked Co')).queryByRole('button', { name: /measure|on a pallet/i })).toBeNull()
})
