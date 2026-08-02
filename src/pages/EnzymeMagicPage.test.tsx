import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnzymeMagicPage } from './EnzymeMagicPage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-07-30',
}))

const record = vi.fn()
const csv = vi.fn()
vi.mock('../lib/emCsv', () => ({ downloadEmCsv: (...a: unknown[]) => csv(...a) }))
vi.mock('../lib/products', () => ({
  useProducts: () => ({ data: [
    { id: 'e1', name: 'Carpet Care', colour_hex: null, company: 'EM', sizes: [] },
    { id: 'e2', name: 'Urine', colour_hex: null, company: 'EM', sizes: [] },
  ] }),
}))
const ROWS = [
  { id: 'r1', made_on: '2026-07-30', product_name: 'Carpet Care', quantity: 24 },
  { id: 'r2', made_on: '2026-07-29', product_name: 'Urine', quantity: 12 },
]
vi.mock('../lib/enzymeMagic', () => ({
  useEmRecords: () => ({ data: ROWS }),
  useRecordEmManufacture: () => ({ mutateAsync: record, isPending: false }),
}))

beforeEach(() => { record.mockReset(); record.mockResolvedValue({ ok: true }); csv.mockClear() })

test('opens on Record manufacturing', () => {
  render(<EnzymeMagicPage />)
  expect(screen.getByLabelText('product')).toBeInTheDocument()
  expect(screen.queryByLabelText('from date')).toBeNull()
})

test('recording needs a product and a quantity of at least 1', async () => {
  render(<EnzymeMagicPage />)
  expect(screen.getByRole('button', { name: /^record$/i })).toBeDisabled()
  await userEvent.selectOptions(screen.getByLabelText('product'), 'e1')
  expect(screen.getByRole('button', { name: /^record$/i })).toBeDisabled() // no quantity yet
  await userEvent.type(screen.getByLabelText('quantity'), '24')
  expect(screen.getByRole('button', { name: /^record$/i })).toBeEnabled()
})

test('recording sends product and quantity, then clears the form', async () => {
  render(<EnzymeMagicPage />)
  await userEvent.selectOptions(screen.getByLabelText('product'), 'e1')
  await userEvent.type(screen.getByLabelText('quantity'), '24')
  await userEvent.click(screen.getByRole('button', { name: /^record$/i }))
  await waitFor(() => expect(record).toHaveBeenCalledWith({ product_id: 'e1', qty: 24 }))
  expect(await screen.findByText(/Recorded 24 × Carpet Care/)).toBeInTheDocument()
  expect(screen.getByLabelText('product')).toHaveValue('')
  expect(screen.getByLabelText('quantity')).toHaveValue(null)
})

test('a rejected record shows the mapped message', async () => {
  record.mockResolvedValue({ ok: false, error_code: 'BAD_PRODUCT' })
  render(<EnzymeMagicPage />)
  await userEvent.selectOptions(screen.getByLabelText('product'), 'e1')
  await userEvent.type(screen.getByLabelText('quantity'), '5')
  await userEvent.click(screen.getByRole('button', { name: /^record$/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/isn't available any more/i)
})

test('the Records view lists newest first with a total, defaulting to this month', async () => {
  render(<EnzymeMagicPage />)
  await userEvent.click(screen.getByRole('button', { name: /^records$/i }))
  expect(screen.getByLabelText('from date')).toHaveValue('2026-07-01')
  expect(screen.getByLabelText('to date')).toHaveValue('2026-07-30')
  const cells = screen.getAllByRole('row').slice(1).map((r) => r.textContent)
  expect(cells[0]).toContain('30/07/2026')
  expect(cells[0]).toContain('Carpet Care')
  expect(cells[1]).toContain('29/07/2026')
  expect(screen.getByLabelText('range total')).toHaveTextContent('36 made') // 24 + 12
})

test('Export CSV is called with the displayed rows and range', async () => {
  render(<EnzymeMagicPage />)
  await userEvent.click(screen.getByRole('button', { name: /^records$/i }))
  await userEvent.click(screen.getByRole('button', { name: /export csv/i }))
  expect(csv).toHaveBeenCalledWith(ROWS, '2026-07-01', '2026-07-30')
})
