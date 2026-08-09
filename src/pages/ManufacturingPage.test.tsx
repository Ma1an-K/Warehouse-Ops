import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../lib/queryClient'
import { ManufacturingPage } from './ManufacturingPage'

const record = vi.fn().mockResolvedValue({ ok: true, allocated: 0, to_stock: 10 })
vi.mock('../lib/manufacturing', () => ({ useRecordManufacture: () => ({ mutateAsync: record, isPending: false }) }))
vi.mock('../lib/products', () => ({
  useProducts: () => ({ data: [{ id: 'p1', name: 'Floor', colour_hex: null, company: 'KC', sizes: ['5L', '1L'] }] }),
}))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrders: () => ({
    data: [
      { id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1', notes: null, created_at: '2026-01-01T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [{ product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 8, qty_allocated: 0, box_weight_kg: 15, is_empty: false }] },
      { id: 'o2', customer_name: 'Woolies', invoice_number: 'INV-2', notes: null, created_at: '2026-01-02T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [{ product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 9, qty_allocated: 0, box_weight_kg: 15, is_empty: false }] },
      { id: 'o3', customer_name: 'Metro', invoice_number: 'INV-3', notes: null, created_at: '2026-01-03T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0,
        lines: [{ product_id: 'p1', product_name: 'Floor', size_code: '1L', qty_needed: 4, qty_allocated: 0, box_weight_kg: 5, is_empty: false }] },
    ],
    isLoading: false,
  }),
}))

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>

async function fillForm(qty = '10', size = '5L') {
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  await userEvent.click(screen.getByRole('button', { name: size }))
  const q = screen.getByLabelText('quantity')
  await userEvent.clear(q); await userEvent.type(q, qty)
}

beforeEach(() => { record.mockClear(); record.mockResolvedValue({ ok: true, allocated: 0, to_stock: 10 }) })

test('picker lists only in-progress orders short on the chosen product AND size', async () => {
  render(wrap(<ManufacturingPage />))
  await fillForm('10')
  await userEvent.click(screen.getByLabelText(/allocate to an order/i))
  expect(await screen.findByText(/Kingsmere Supply Partners/)).toBeInTheDocument()
  expect(screen.getByText(/Woolies/)).toBeInTheDocument()
  expect(screen.queryByText(/Metro/)).toBeNull() // different size
})

test('selecting orders updates the allocated / to-stock counter', async () => {
  render(wrap(<ManufacturingPage />))
  await fillForm('20')
  await userEvent.click(screen.getByLabelText(/allocate to an order/i))
  await userEvent.click(await screen.findByRole('button', { name: /Kingsmere Supply Partners/ }))
  expect(screen.getByText(/Allocated 8 \/ 20/)).toBeInTheDocument()
  expect(screen.getByText(/12 to live stock/)).toBeInTheDocument()
})

test('an order too big for the remaining batch is disabled with a hint', async () => {
  render(wrap(<ManufacturingPage />))
  await fillForm('10')
  await userEvent.click(screen.getByLabelText(/allocate to an order/i))
  await userEvent.click(await screen.findByRole('button', { name: /Kingsmere Supply Partners/ })) // 8 of 10, 2 left
  const woolies = screen.getByRole('button', { name: /Woolies/ })
  expect(woolies).toBeDisabled()
  expect(woolies).toHaveTextContent(/only 2 left/i)
})

test('with allocate off, confirm sends an empty order list', async () => {
  render(wrap(<ManufacturingPage />))
  await fillForm('10')
  await userEvent.click(screen.getByRole('button', { name: /record/i }))
  await waitFor(() => expect(record).toHaveBeenCalledWith({ product_id: 'p1', size_code: '5L', qty: 10, order_ids: [] }))
})

test('confirm is disabled until the form is valid, and the form resets on success', async () => {
  render(wrap(<ManufacturingPage />))
  expect(screen.getByRole('button', { name: /record/i })).toBeDisabled()
  await fillForm('10')
  const btn = screen.getByRole('button', { name: /record/i })
  expect(btn).toBeEnabled()
  await userEvent.click(btn)
  await waitFor(() => expect(screen.getByRole('button', { name: 'product' })).toHaveTextContent('Choose a product'))
  expect(await screen.findByText(/Recorded 10/)).toBeInTheDocument()
})

test('STALE_PLAN shows the mapped sentence and preserves product/size/qty', async () => {
  record.mockResolvedValue({ ok: false, error_code: 'STALE_PLAN', order_id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1', reason: 'already_full' })
  render(wrap(<ManufacturingPage />))
  await fillForm('10')
  await userEvent.click(screen.getByLabelText(/allocate to an order/i))
  await userEvent.click(await screen.findByRole('button', { name: /Kingsmere Supply Partners/ }))
  await userEvent.click(screen.getByRole('button', { name: /record/i }))
  expect(await screen.findByText(/Kingsmere Supply Partners \(INV-1\) has already been filled by someone else/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'product' })).toHaveTextContent('Floor') // entry preserved
  expect(screen.getByLabelText('quantity')).toHaveValue(10)
})

test('the size pills only offer the chosen product\'s sizes', async () => {
  render(wrap(<ManufacturingPage />))
  expect(screen.getByText(/pick a product first/i)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.click(screen.getByRole('option', { name: 'Floor' }))
  expect(screen.getByRole('button', { name: '5L' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '1L' })).toBeInTheDocument()
})
