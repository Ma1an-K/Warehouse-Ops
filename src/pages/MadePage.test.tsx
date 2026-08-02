import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MadePage } from './MadePage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-07-30',
}))

const download = vi.fn()
vi.mock('../lib/madeWorkbook', () => ({ downloadMadeWorkbook: (...a: unknown[]) => download(...a) }))

vi.mock('../lib/products', () => ({
  useProductsInCatalogueOrder: () => ({ data: [
    { id: 'p1', name: 'Citrus Degreaser' },
    { id: 'p2', name: 'Heavy Duty Solvent Solvent' },
    { id: 'p3', name: 'Neutral Floor Wash' },
  ] }),
}))

const byDay: Record<string, { product_id: string; size_code: string; quantity: number }[]> = {
  '2026-07-30': [
    { product_id: 'p3', size_code: '5L', quantity: 8 },
    { product_id: 'p3', size_code: '20L', quantity: 1 },
    { product_id: 'p2', size_code: '10L', quantity: 3 },
    { product_id: 'p2', size_code: '10L', quantity: 3 },
  ],
  '2026-07-29': [],
}
vi.mock('../lib/manufacturing', () => ({
  useManufacturedOn: (date: string) => ({ data: byDay[date] ?? [], isLoading: false }),
}))

beforeEach(() => { download.mockClear() })

const cells = (productName: string) => {
  const row = screen.getByText(productName).closest('tr')!
  return within(row).getAllByRole('cell').slice(1).map((td) => td.textContent)
}

test('renders every product with quantities in the right cells and blanks elsewhere', () => {
  render(<MadePage />)
  // columns are 500ml, 750ml, 1L, 5L, 10L, 20L
  expect(cells('Neutral Floor Wash')).toEqual(['', '', '', '8', '', '1'])
  expect(cells('Heavy Duty Solvent Solvent')).toEqual(['', '', '', '', '6', ''])   // two runs summed
  expect(cells('Citrus Degreaser')).toEqual(['', '', '', '', '', ''])       // nothing made
})

test('shows the day total', () => {
  render(<MadePage />)
  expect(screen.getByLabelText('day total')).toHaveTextContent('15 boxes')
})

test('the forward arrow is disabled on today, and stepping back re-queries', async () => {
  render(<MadePage />)
  expect(screen.getByRole('button', { name: /next day/i })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: /previous day/i }))
  expect(screen.getByText(/Wed 29 Jul/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /next day/i })).toBeEnabled()
  // the previous day has no records, but every product row is still there
  expect(screen.getByLabelText('day total')).toHaveTextContent('0 boxes')
  expect(cells('Neutral Floor Wash')).toEqual(['', '', '', '', '', ''])
})

test('download passes the displayed day and its grid', async () => {
  render(<MadePage />)
  await userEvent.click(screen.getByRole('button', { name: /download xlsx/i }))
  expect(download).toHaveBeenCalledWith(
    expect.objectContaining({ total: 15, sizes: ['500ml', '750ml', '1L', '5L', '10L', '20L'] }),
    '2026-07-30',
  )
})

test('week and month jumps move by the right amount', async () => {
  render(<MadePage />)
  await userEvent.click(screen.getByRole('button', { name: /previous week/i }))
  expect(screen.getByText(/Thu 23 Jul/)).toBeInTheDocument()   // 30 Jul - 7 days
  await userEvent.click(screen.getByRole('button', { name: /previous month/i }))
  expect(screen.getByText(/Tue 23 Jun/)).toBeInTheDocument()   // then -1 month
})

test('jumping forward lands on today rather than overshooting', async () => {
  render(<MadePage />)
  await userEvent.click(screen.getByRole('button', { name: /previous day/i }))
  expect(screen.getByText(/Wed 29 Jul/)).toBeInTheDocument()
  // a whole month forward from yesterday would be in the future, so it clamps
  await userEvent.click(screen.getByRole('button', { name: /next month/i }))
  expect(screen.getByText(/Thu 30 Jul/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /next month/i })).toBeDisabled()
})
