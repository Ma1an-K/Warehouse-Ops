import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToManufacturePage } from './ToManufacturePage'

// the label-colour stripe reads the catalogue; irrelevant to these assertions
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))

const record = vi.fn().mockResolvedValue({ ok: true, allocated: 17, to_stock: 1 })
vi.mock('../lib/manufacturing', () => ({ useRecordManufacture: () => ({ mutateAsync: record, isPending: false }) }))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [{ product_id: 'p1', product_name: 'Floor', size_code: '5L', quantity: 6 }] }) }))

const line = (product_id: string, product_name: string, size_code: string, needed: number, allocated: number) =>
  ({ product_id, product_name, size_code, qty_needed: needed, qty_allocated: allocated, box_weight_kg: 15, is_empty: false })

vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrders: () => ({
    data: [
      { id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1', notes: null, created_at: '2026-01-01T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0, lines: [line('p1', 'Neutral Floor Wash', '5L', 8, 0)] },
      { id: 'o2', customer_name: 'Woolies', invoice_number: 'INV-2', notes: null, created_at: '2026-01-02T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0, lines: [line('p1', 'Neutral Floor Wash', '5L', 9, 0)] },
      { id: 'o3', customer_name: 'Metro', invoice_number: 'INV-3', notes: null, created_at: '2026-01-03T00:00:00Z', status: 'in_progress', allocate_on: true, weight_kg: 0, lines: [line('p1', 'Neutral Floor Wash', '5L', 7, 0)] },
    ],
    isLoading: false,
  }),
}))

beforeEach(() => { record.mockClear() })

test('shows outstanding, in stock and the make amount', () => {
  render(<ToManufacturePage />)
  expect(screen.getByText(/Neutral Floor Wash · 5L/)).toBeInTheDocument()
  // The amount to make is the number the row is opened for, so it carries a
  // badge of its own rather than sitting at the end of a sentence.
  expect(screen.getByText('make 18')).toBeInTheDocument()
  expect(screen.getByText(/24 outstanding · 6 in stock · 3 orders waiting/)).toBeInTheDocument()
})

test('expanding a row lists the waiting orders oldest first with their needs', async () => {
  render(<ToManufacturePage />)
  await userEvent.click(screen.getByRole('button', { name: /expand Neutral Floor Wash 5L/i }))
  const rows = screen.getAllByText(/needs \d+/).map((el) => el.textContent)
  expect(rows).toEqual(['needs 8', 'needs 9', 'needs 7'])
  expect(screen.getByText(/Kingsmere Supply Partners/)).toBeInTheDocument()
})

test('quick manufacture confirms then sends make and the oldest-first order ids', async () => {
  render(<ToManufacturePage />)
  await userEvent.click(screen.getByRole('button', { name: /quick manufacture 18/i }))
  expect(screen.getByRole('dialog')).toHaveTextContent(/18 × Neutral Floor Wash 5L/)
  await userEvent.click(screen.getByRole('button', { name: /^manufacture$/i }))
  await waitFor(() => expect(record).toHaveBeenCalledWith({
    product_id: 'p1', size_code: '5L', qty: 18, order_ids: ['o1', 'o2', 'o3'],
  }))
})

test('each waiting order has its own manufacture button', async () => {
  render(<ToManufacturePage />)
  await userEvent.click(screen.getByRole('button', { name: /expand Neutral Floor Wash 5L/i }))
  expect(screen.getByRole('button', { name: /manufacture 8/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /manufacture 9/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /manufacture 7/i })).toBeInTheDocument()
})

test('drums and bottles are separated, because they are different jobs', async () => {
  render(<ToManufacturePage />)
  const tabs = screen.getByRole('group', { name: /container type/i })
  expect(within(tabs).getByRole('button', { name: 'All (1)' })).toHaveAttribute('aria-pressed', 'true')

  // The only outstanding row is a 5L, so Drums is empty and says why.
  await userEvent.click(within(tabs).getByRole('button', { name: /^Drums/ }))
  expect(screen.queryByText(/Neutral Floor Wash · 5L/)).toBeNull()
  expect(screen.getByText(/everything outstanding is bottles/i)).toBeInTheDocument()

  await userEvent.click(within(tabs).getByRole('button', { name: /^Bottles/ }))
  expect(screen.getByText(/Neutral Floor Wash · 5L/)).toBeInTheDocument()
})
