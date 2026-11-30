import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { DashboardPage } from './DashboardPage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-07-31',
}))

let role = 'employee'
vi.mock('../auth/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Alex Moreau', role }, role, status: 'authed' }),
}))

const line = (product_id: string, product_name: string, size_code: string, needed: number, allocated: number) =>
  ({ product_id, product_name, size_code, qty_needed: needed, qty_allocated: allocated, box_weight_kg: 15, is_empty: false })

const order = (id: string, customer: string, created_at: string, lines: ReturnType<typeof line>[]) =>
  ({ id, customer_name: customer, invoice_number: `INV-${id}`, notes: null, created_at,
     status: 'in_progress' as const, allocate_on: true, weight_kg: 0, lines })

let orders = [
  order('o4', 'Metro', '2026-01-04', [line('p4', 'Bin & Chute Wash', '20L', 2, 0)]),
  order('o1', 'Kingsmere Supply Partners', '2026-01-01', [line('p1', 'Neutral Floor Wash', '5L', 20, 2), line('p2', 'Heavy Duty Solvent', '5L', 9, 0)]),
  order('o2', 'Woolies', '2026-01-02', [line('p3', 'Multi-Purpose Base', '750ml', 4, 0)]),
  order('o3', 'Bunnings', '2026-01-03', [line('p1', 'Neutral Floor Wash', '5L', 6, 0)]),
]
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrders: () => ({ data: orders, isLoading: false }),
  useOrderCounts: () => ({ data: { in_progress: 4, wrapped: 2, booked: 0 } }),
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))

let made: { product_id: string; size_code: string; quantity: number }[] = [
  { product_id: 'p1', size_code: '5L', quantity: 30 },
  { product_id: 'p2', size_code: '5L', quantity: 12 },
]
vi.mock('../lib/manufacturing', () => ({ useManufacturedOn: () => ({ data: made }) }))

const wrap = (ui: React.ReactNode) => <MemoryRouter>{ui}</MemoryRouter>

beforeEach(() => { role = 'employee' })

test('greets the signed-in user', () => {
  render(wrap(<DashboardPage />))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Hello, Alex Moreau/)
})

test('quick actions link to scanning and recording', () => {
  render(wrap(<DashboardPage />))
  expect(screen.getByRole('link', { name: /scan an order/i })).toHaveAttribute('href', '/upload')
  expect(screen.getByRole('link', { name: /record manufacturing/i })).toHaveAttribute('href', '/manufacturing')
})

test('products to manufacture are counted and listed, with a way through', () => {
  render(wrap(<DashboardPage />))
  // 4 product+size combinations are short across the orders
  const section = within(screen.getByRole('region', { name: /products to manufacture/i }))
  expect(section.getByRole('link', { name: /open manufacturing list/i })).toHaveAttribute('href', '/to-manufacture')
  expect(section.getByText('Heavy Duty Solvent')).toBeInTheDocument()
  expect(section.getAllByText(/make \d+/).length).toBe(4)
})

test('orders in progress list oldest first, with how much of each is allocated', () => {
  render(wrap(<DashboardPage />))
  expect(screen.getAllByRole('link', { name: /open orders/i })[0]).toHaveAttribute('href', '/orders')
  // Wrapped and Booked are freight's: their cards open the Freight page.
  for (const l of screen.getAllByRole('link', { name: /open freight/i })) expect(l).toHaveAttribute('href', '/freight')
  expect(screen.getByText('Kingsmere Supply Partners')).toBeInTheDocument()      // oldest first
  expect(screen.getByText('Woolies')).toBeInTheDocument()
  expect(screen.getByText('Bunnings')).toBeInTheDocument()
  expect(screen.getByText('Metro')).toBeInTheDocument()      // five fit now
  expect(screen.getByText('0/2')).toBeInTheDocument()        // Kingsmere Supply Partners: neither line filled
})

test('each waiting order links through to itself on the Orders page', () => {
  render(wrap(<DashboardPage />))
  // Named by customer and invoice, since the row shows both.
  const row = screen.getByRole('link', { name: /Kingsmere/ })
  expect(row).toHaveAttribute('href', '/orders?order=o1')
  expect(screen.getByRole('link', { name: /Metro/ })).toHaveAttribute('href', '/orders?order=o4')
})

test("Made today totals the day's manufacturing", async () => {
  render(wrap(<DashboardPage />))
  expect(screen.getByText('42')).toBeInTheDocument()          // the count badge
  await userEvent.click(screen.getByRole('button', { name: /expand made today/i }))
  expect(screen.getByText('42 boxes recorded today.')).toBeInTheDocument()
})

test('only an admin gets a link through to the breakdown', async () => {
  const { unmount } = render(wrap(<DashboardPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand made today/i }))
  expect(screen.queryByRole('link', { name: /open reports/i })).toBeNull()
  unmount()

  role = 'admin'
  render(wrap(<DashboardPage />))
  await userEvent.click(screen.getByRole('button', { name: /expand made today/i }))
  expect(screen.getByRole('link', { name: /open reports/i })).toHaveAttribute('href', '/reports')
})

test('empty states say what they mean', async () => {
  orders = []
  made = []
  render(wrap(<DashboardPage />))
  expect(screen.getByText('All caught up')).toBeInTheDocument()
  expect(screen.getByText('No orders in progress')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /expand made today/i }))
  expect(screen.getByText('Nothing manufactured yet today.')).toBeInTheDocument()
})
