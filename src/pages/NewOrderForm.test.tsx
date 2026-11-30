import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { NewOrderForm } from './NewOrderForm'

const create = vi.fn().mockResolvedValue({ ok: true, order_id: 'o1' })
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useCreateOrder: () => ({ mutateAsync: create, isPending: false }),
}))
vi.mock('../lib/products', async (orig) => ({
  ...(await orig<typeof import('../lib/products')>()),
  useProducts: () => ({ data: [{ id: 'p1', name: 'Floor', colour_hex: null, company: 'KC', sizes: ['1L', '5L'] }], isLoading: false }),
}))

function wrap(ui: React.ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

test('builds a line and submits create_order', async () => {
  render(wrap(<NewOrderForm onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText('customer'), 'Acme')
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  await userEvent.click(screen.getByRole('button', { name: '5L' }))
  await userEvent.clear(screen.getByLabelText(/quantity/i)); await userEvent.type(screen.getByLabelText(/quantity/i), '3')
  await userEvent.click(screen.getByRole('button', { name: /add line/i }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    customer: 'Acme', allocate: true, lines: [{ product_id: 'p1', size_code: '5L', qty: 3, empty: false }],
  })))
})

test('an empty-bottle line is submitted with empty: true', async () => {
  render(wrap(<NewOrderForm onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText('customer'), 'Kingsmere Supply Partners')
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  await userEvent.click(screen.getByRole('button', { name: '5L' }))
  const qty = screen.getByLabelText('quantity')
  await userEvent.clear(qty); await userEvent.type(qty, '15')
  await userEvent.click(screen.getByLabelText('empty bottles'))
  await userEvent.click(screen.getByRole('button', { name: /add line/i }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    lines: [{ product_id: 'p1', size_code: '5L', qty: 15, empty: true }],
  })))
})

test('a typed delivery address goes with the order, and none is sent when it is left blank', async () => {
  create.mockClear()
  render(wrap(<NewOrderForm onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText('customer'), 'Acme')
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  await userEvent.click(screen.getByRole('button', { name: '5L' }))
  await userEvent.click(screen.getByRole('button', { name: /add line/i }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ shipTo: null })))

  await userEvent.type(screen.getByLabelText('ship to suburb'), 'Lantern')
  await userEvent.type(screen.getByLabelText('ship to state'), 'nsw')
  await userEvent.type(screen.getByLabelText('ship to postcode'), '2165')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenLastCalledWith(expect.objectContaining({
    shipTo: { name: '', street: '', suburb: 'Lantern', state: 'NSW', postcode: '2165' },
  })))
})

test('a typed customer PO goes with the order, trimmed, and none is sent when it is left blank', async () => {
  create.mockClear()
  render(wrap(<NewOrderForm onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText('customer'), 'Redgum')
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  await userEvent.click(screen.getByRole('button', { name: '5L' }))
  await userEvent.click(screen.getByRole('button', { name: /add line/i }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: null })))

  const po = screen.getByLabelText('customer po')
  expect(po).toHaveAttribute('maxLength', '50')
  await userEvent.type(po, ' PV317044 ')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ purchaseOrder: 'PV317044' })))
})
