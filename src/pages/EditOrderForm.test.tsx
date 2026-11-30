import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { EditOrderForm } from './EditOrderForm'
import type { Order } from '../lib/orders'

const edit = vi.fn().mockResolvedValue({ ok: true, shortfalls: [] })
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useEditOrder: () => ({ mutateAsync: edit, isPending: false }),
}))
vi.mock('../lib/stock', () => ({
  useStock: () => ({ data: [
    { product_id: 'p1', product_name: 'Floor', size_code: '5L', quantity: 6 },
    { product_id: 'p2', product_name: 'Glass', size_code: '1L', quantity: 0 },
  ] }),
}))
vi.mock('../lib/products', () => ({
  useProducts: () => ({ data: [
    { id: 'p1', name: 'Floor', colour_hex: null, company: 'KC', sizes: ['5L', '1L'] },
    { id: 'p3', name: 'Oven', colour_hex: null, company: 'KC', sizes: ['5L'] },
  ] }),
}))

const order: Order = {
  id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1', notes: null, created_at: '2026-01-01T00:00:00Z',
  status: 'in_progress', allocate_on: true, no_pallet: false, weight_kg: 0, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null,
  lines: [
    { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 12, qty_allocated: 2, box_weight_kg: 15, is_empty: false },
    { product_id: 'p2', product_name: 'Glass', size_code: '1L', qty_needed: 4, qty_allocated: 4, box_weight_kg: 9, is_empty: false },
  ],
}

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
beforeEach(() => { edit.mockClear(); edit.mockResolvedValue({ ok: true, shortfalls: [] }) })

test('opens pre-filled and saving untouched sends current values', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  expect(screen.getByLabelText('customer')).toHaveValue('Kingsmere Supply Partners')
  expect(screen.getByLabelText('needed Floor 5L')).toHaveValue(12)
  expect(screen.getByLabelText('allocated Floor 5L')).toHaveTextContent('2/12')
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenCalledWith({
    orderId: 'o1', customer: 'Kingsmere Supply Partners', invoice: 'INV-1', notes: null,
    shipTo: { name: '', street: '', suburb: '', state: '', postcode: '' },
    purchaseOrder: '',
    lines: [
      { product_id: 'p1', size_code: '5L', qty_needed: 12, qty_allocated: 2, is_empty: false },
      { product_id: 'p2', size_code: '1L', qty_needed: 4, qty_allocated: 4, is_empty: false },
    ],
  }))
})

test('the allocate popup shows allocated of needed, and what is available', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Floor 5L/i }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(/Allocated of needed\s*2\/12/)
  expect(dialog).toHaveTextContent(/Available in live stock\s*6/)
  // needs 10 more but only 6 on the shelf, so stock is the binding limit
  expect(dialog).toHaveTextContent(/Up to 6\. There are only 6 in live stock/)
})

test('the amount is capped at min(still needed, live stock) and says why', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Floor 5L/i }))
  const field = screen.getByLabelText('allocate amount')
  await userEvent.clear(field); await userEvent.type(field, '9')
  expect(field).toHaveValue(6) // clamped, cannot be typed past
  expect(screen.getByRole('alert')).toHaveTextContent(/only 6 in live stock/i)
  await userEvent.click(screen.getByRole('button', { name: /done/i }))
  expect(screen.getByLabelText('allocated Floor 5L')).toHaveTextContent('8/12') // 2 + 6
})

test('when the order is the binding limit, the explanation says so', async () => {
  const nearlyFull: Order = { ...order, lines: [
    { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 4, qty_allocated: 2, box_weight_kg: 15, is_empty: false },
  ] }
  render(wrap(<EditOrderForm order={nearlyFull} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Floor 5L/i }))
  // needs 2 more, 6 on the shelf → the order is what limits it
  expect(screen.getByRole('dialog')).toHaveTextContent(/Up to 2\. This order only needs 2 more/)
})

test('deallocate mode returns boxes without negative numbers', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Glass 1L/i })) // 4/4, no stock
  await userEvent.click(screen.getByLabelText('deallocate mode'))
  expect(screen.getByRole('dialog')).toHaveTextContent(/returns them to live stock/i)
  const field = screen.getByLabelText('allocate amount')
  await userEvent.clear(field); await userEvent.type(field, '3')
  await userEvent.click(screen.getByRole('button', { name: /done/i }))
  expect(screen.getByLabelText('allocated Glass 1L')).toHaveTextContent('1/4') // 4 - 3
})

test('deallocate is capped at what the line actually holds', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Glass 1L/i }))
  await userEvent.click(screen.getByLabelText('deallocate mode'))
  const field = screen.getByLabelText('allocate amount')
  await userEvent.clear(field); await userEvent.type(field, '9')
  expect(field).toHaveValue(4)
  expect(screen.getByRole('alert')).toHaveTextContent(/only holds 4/i)
})

test('a fully allocated line with no stock cannot allocate more', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Glass 1L/i })) // 4/4, 0 stock
  expect(screen.getByRole('dialog')).toHaveTextContent(/already has everything it needs/i)
})

test('cancelling the popup leaves the allocation alone', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /allocate Glass 1L/i }))
  await userEvent.click(screen.getByLabelText('deallocate mode'))
  await userEvent.clear(screen.getByLabelText('allocate amount'))
  await userEvent.type(screen.getByLabelText('allocate amount'), '4')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /cancel/i }))
  expect(screen.getByLabelText('allocated Glass 1L')).toHaveTextContent('4/4')
})

test('lowering needed clamps allocated down with it', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  const needed = screen.getByLabelText('needed Glass 1L')
  await userEvent.clear(needed); await userEvent.type(needed, '2')
  expect(screen.getByLabelText('allocated Glass 1L')).toHaveTextContent('2/2')
})

test('remove excludes the line from the payload', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /remove Glass 1L/i }))
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenCalledWith(expect.objectContaining({
    lines: [{ product_id: 'p1', size_code: '5L', qty_needed: 12, qty_allocated: 2, is_empty: false }],
  })))
})

const openAdd = () => userEvent.click(screen.getByRole('button', { name: /\+ add product/i }))
const confirmAdd = () => userEvent.click(screen.getByRole('button', { name: /add line/i }))

test('add product is behind a button and opens a popup', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  expect(screen.queryByLabelText('new quantity')).toBeNull() // hidden until asked for
  await openAdd()
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByLabelText('product')).toBeInTheDocument()
  expect(within(dialog).getByLabelText('size')).toBeInTheDocument()
  expect(within(dialog).getByLabelText('new quantity')).toBeInTheDocument()
})

test('adding a line requires a product, a size, and a sane quantity', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await openAdd()
  await confirmAdd()
  expect(screen.getByRole('alert')).toHaveTextContent('Pick a product.')

  await userEvent.selectOptions(screen.getByLabelText('product'), 'p3')
  await confirmAdd()
  expect(screen.getByRole('alert')).toHaveTextContent('Pick a size.')

  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  for (const q of ['0', '-3', '2.5']) {
    const field = screen.getByLabelText('new quantity')
    await userEvent.clear(field); await userEvent.type(field, q)
    await confirmAdd()
    expect(screen.getByRole('alert')).toHaveTextContent(/whole number of at least 1/i)
  }
  expect(screen.getByRole('dialog')).toBeInTheDocument() // stays open on a bad entry
})

test('adding a duplicate product + size is refused', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await openAdd()
  await userEvent.selectOptions(screen.getByLabelText('product'), 'p1')
  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  await confirmAdd()
  expect(screen.getByRole('alert')).toHaveTextContent(/already on the order/i)
})

test('a new line defaults to zero allocated', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await openAdd()
  await userEvent.selectOptions(screen.getByLabelText('product'), 'p3')
  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  const qty = screen.getByLabelText('new quantity')
  await userEvent.clear(qty); await userEvent.type(qty, '5')
  await confirmAdd()
  expect(screen.queryByRole('dialog')).toBeNull() // closes on success
  expect(screen.getByLabelText('allocated Oven 5L')).toHaveTextContent('0/5')
})

test('the popup warns when live stock cannot cover the quantity', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /remove Floor 5L/i }))
  await openAdd()
  await userEvent.selectOptions(screen.getByLabelText('product'), 'p1')
  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  const qty = screen.getByLabelText('new quantity')
  await userEvent.clear(qty); await userEvent.type(qty, '10')
  await userEvent.click(screen.getByLabelText('allocate from live stock'))
  expect(screen.getByRole('dialog')).toHaveTextContent(/6 in live stock/)
  expect(screen.getByRole('dialog')).toHaveTextContent(/Only 6 can be allocated — the other 4 will stay outstanding/)
})

test('allocate from live stock at add time takes min(qty, available)', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /remove Floor 5L/i }))
  await openAdd()
  await userEvent.selectOptions(screen.getByLabelText('product'), 'p1')
  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  const qty = screen.getByLabelText('new quantity')
  await userEvent.clear(qty); await userEvent.type(qty, '10')
  await userEvent.click(screen.getByLabelText('allocate from live stock'))
  await confirmAdd()
  expect(screen.getByLabelText('allocated Floor 5L')).toHaveTextContent('6/10') // min(10, 6)
})

test('saving rejects a bad quantity on an existing line instead of coercing it', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  const needed = screen.getByLabelText('needed Floor 5L')
  await userEvent.clear(needed)
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  expect(screen.getByText(/Floor 5L needs a whole quantity of at least 1/i)).toBeInTheDocument()
  expect(edit).not.toHaveBeenCalled()
})

test('a shortfall response is reported', async () => {
  edit.mockResolvedValue({ ok: true, shortfalls: [{ product_name: 'Floor', size: '5L', requested: 6, allocated: 4 }] })
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  expect(await screen.findByText(/stock ran short.*4 of 6 allocated to Floor 5L/i)).toBeInTheDocument()
})

test('BAD_STATE renders its mapped message', async () => {
  edit.mockResolvedValue({ ok: false, error_code: 'BAD_STATE' })
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  expect(await screen.findByText(/wrapped or sent out by someone else/i)).toBeInTheDocument()
})

test('adding an empty-bottle line marks it allocated and hides the allocate control', async () => {
  render(wrap(<EditOrderForm order={order} onDone={() => {}} />))
  await userEvent.click(screen.getByRole('button', { name: /\+ add product/i }))
  await userEvent.selectOptions(screen.getByLabelText('product'), 'p3')
  await userEvent.selectOptions(screen.getByLabelText('size'), '5L')
  const qty = screen.getByLabelText('new quantity')
  await userEvent.clear(qty); await userEvent.type(qty, '12')
  await userEvent.click(screen.getByLabelText('empty bottles'))
  expect(screen.getByRole('dialog')).toHaveTextContent(/Bottles/)
  expect(screen.queryByLabelText('allocate from live stock')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /add line/i }))
  expect(screen.queryByRole('button', { name: /allocate Oven 5L/i })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenCalledWith(expect.objectContaining({
    lines: expect.arrayContaining([
      { product_id: 'p3', size_code: '5L', qty_needed: 12, qty_allocated: 12, is_empty: true },
    ]),
  })))
})

test('the header offers a way back out of the order', async () => {
  const onDone = vi.fn()
  render(wrap(<EditOrderForm order={order} onDone={onDone} />))
  await userEvent.click(screen.getByRole('button', { name: /back to orders/i }))
  expect(onDone).toHaveBeenCalled()
})

test('the delivery address opens filled in and a correction is saved', async () => {
  const shipTo = { name: 'Ellery & Sons Pty Ltd', street: '12 Lantern St', suburb: 'Lantern', state: 'NSW', postcode: '2165' }
  render(wrap(<EditOrderForm order={{ ...order, ship_to: shipTo }} onDone={() => {}} />))
  expect(screen.getByLabelText('ship to street')).toHaveValue('12 Lantern St')
  const postcode = screen.getByLabelText('ship to postcode')
  await userEvent.clear(postcode)
  await userEvent.type(postcode, '2166')
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenCalledWith(expect.objectContaining({ shipTo: { ...shipTo, postcode: '2166' } })))
})

test('the customer PO opens filled in; untouched it is sent as it is, cleared it is sent blank', async () => {
  render(wrap(<EditOrderForm order={{ ...order, purchase_order: 'PO618' }} onDone={() => {}} />))
  const po = screen.getByLabelText('customer po')
  expect(po).toHaveValue('PO618')
  expect(po).toHaveAttribute('maxLength', '50')

  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: 'PO618' })))

  await userEvent.clear(po)
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
  await waitFor(() => expect(edit).toHaveBeenLastCalledWith(expect.objectContaining({ purchaseOrder: '' })))
})
