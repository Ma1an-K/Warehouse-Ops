import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { OrdersPage } from './OrdersPage'

const wrapPlan = vi.fn()
const wrapOrder = vi.fn().mockResolvedValue({ ok: true })
// The Freight broker 1 sync's marks are tested in ConsignmentMark.test.tsx; here it has found nothing, and reads nothing.
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => ({ isSuccess: true, data: { consignments: [], links: [], lastRun: null, lastGoodRun: null } }),
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 0, booked: 0 } }),
  useOrders: (status: string) => ({
    data: status === 'in_progress' ? [{ id: 'o1', customer_name: 'Acme', invoice_number: null, notes: null, status: 'in_progress', allocate_on: true, weight_kg: 0,
      lines: [{ product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 2, box_weight_kg: 15, is_empty: false }] }] : [],
    isLoading: false,
  }),
  useWrapPlan: () => ({ mutateAsync: wrapPlan, isPending: false }),
  useWrapOrder: () => ({ mutateAsync: wrapOrder, isPending: false }),
  useSendOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function wrap(ui: React.ReactNode) {
  return <MemoryRouter><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>
}

const plan = (needsManufacture: boolean) => ({
  ok: true,
  plan: needsManufacture
    ? { already_full: false, needs_manufacture: true, from_stock: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 2 }], to_manufacture: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 4 }] }
    : { already_full: false, needs_manufacture: false, from_stock: [{ product_id: 'p1', product_name: 'Floor', size: '5L', qty: 6 }], to_manufacture: [] },
})
const done = () => userEvent.click(screen.getByRole('button', { name: /^done$/i }))
const ask = () => screen.findByRole('dialog', { name: 'On a pallet?' })

beforeEach(() => { wrapPlan.mockReset(); wrapOrder.mockReset().mockResolvedValue({ ok: true }) })

test('there is one Done button, and no Wrap', () => {
  render(wrap(<OrdersPage />))
  expect(screen.getByRole('button', { name: /^done$/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^wrap$/i })).toBeNull()
})

test('Done needing manufacture confirms the manufacturing first, then asks On a pallet?; No wraps as No pallet', async () => {
  wrapPlan.mockResolvedValueOnce(plan(true))
  render(wrap(<OrdersPage />))
  await done()
  await waitFor(() => expect(wrapPlan).toHaveBeenCalledWith({ orderId: 'o1' }))
  await screen.findByText(/manufactured/i)
  expect(screen.getByText(/4/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
  expect(wrapOrder).not.toHaveBeenCalled()
  await userEvent.click(within(await ask()).getByRole('button', { name: 'No, not on a pallet' }))
  await waitFor(() => expect(wrapOrder).toHaveBeenCalledWith({ orderId: 'o1', noPallet: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('Yes opens the measuring form; the rows are wrapped with the Order, by keyboard alone', async () => {
  wrapPlan.mockResolvedValueOnce(plan(false))
  render(wrap(<OrdersPage />))
  await done()
  expect(within(await ask()).getByRole('button', { name: 'Yes, on a pallet' })).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  const form = screen.getByRole('dialog', { name: 'Measure pallets' })
  expect(within(form).queryByLabelText(/weight|kg/i)).toBeNull()
  await userEvent.keyboard('117{Tab}117{Tab}140{Enter}')
  await waitFor(() => expect(wrapOrder).toHaveBeenCalledWith({ orderId: 'o1', pallets: [{ type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 }] }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('Measure later wraps the Order with no pallet rows', async () => {
  wrapPlan.mockResolvedValueOnce(plan(false))
  render(wrap(<OrdersPage />))
  await done()
  await userEvent.click(within(await ask()).getByRole('button', { name: 'Yes, on a pallet' }))
  await userEvent.click(screen.getByRole('button', { name: 'Measure later' }))
  await waitFor(() => expect(wrapOrder).toHaveBeenCalledWith({ orderId: 'o1', pallets: [] }))
})

test('backing out of either question wraps nothing', async () => {
  wrapPlan.mockResolvedValue(plan(false))
  render(wrap(<OrdersPage />))
  await done()
  await userEvent.click(within(await ask()).getByRole('button', { name: 'Cancel' }))
  await done()
  await userEvent.click(within(await ask()).getByRole('button', { name: 'Yes, on a pallet' }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(wrapOrder).not.toHaveBeenCalled()
})

test('a wrap that fails says so and keeps the form open', async () => {
  wrapPlan.mockResolvedValueOnce(plan(false))
  wrapOrder.mockResolvedValueOnce({ ok: false, error_code: 'BAD_STATE' })
  render(wrap(<OrdersPage />))
  await done()
  await userEvent.click(within(await ask()).getByRole('button', { name: 'Yes, on a pallet' }))
  await userEvent.click(screen.getByRole('button', { name: 'Measure later' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't wrap the order. Try again.")
  expect(screen.getByRole('dialog', { name: 'Measure pallets' })).toBeInTheDocument()
})
