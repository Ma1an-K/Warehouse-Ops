import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { StockPage } from './StockPage'

// the label-colour stripe reads the catalogue; irrelevant to these assertions
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))

const setQty = vi.fn().mockResolvedValue({ ok: true })
vi.mock('../lib/stock', async (orig) => ({
  ...(await orig<typeof import('../lib/stock')>()),
  useStock: () => ({
    data: [
      { product_id: '1', product_name: 'Floor', size_code: '1L', quantity: 3 },
      { product_id: '2', product_name: 'Glass', size_code: '5L', quantity: 0 },
    ],
    isLoading: false,
  }),
  useSetStockQuantity: () => ({ mutateAsync: setQty, isPending: false }),
}))

function wrap(ui: React.ReactNode) {
  return <MemoryRouter><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>
}

test('lists stock rows and filters by search', async () => {
  render(wrap(<StockPage />))
  expect(screen.getByText('Floor')).toBeInTheDocument()
  expect(screen.getByText('Glass')).toBeInTheDocument()
  await userEvent.type(screen.getByRole('searchbox'), 'floor')
  await waitFor(() => expect(screen.queryByText('Glass')).toBeNull())
})

test('groups start closed and open on tap', async () => {
  render(wrap(<StockPage />))
  expect(screen.queryByRole('button', { name: /edit Floor 1L/i })).toBeNull()
  await userEvent.click(screen.getByRole('button', { expanded: false, name: /Floor/ }))
  expect(screen.getByRole('button', { name: /edit Floor 1L/i })).toBeInTheDocument()
})

test('editing a quantity calls setStockQuantity with the shown value as expected_qty', async () => {
  render(wrap(<StockPage />))
  await userEvent.click(screen.getByRole('button', { expanded: false, name: /Floor/ }))
  await userEvent.click(screen.getByRole('button', { name: /edit Floor 1L/i }))
  const input = screen.getByRole('spinbutton')
  await userEvent.clear(input); await userEvent.type(input, '5')
  await userEvent.click(screen.getByRole('button', { name: /save/i }))
  await waitFor(() => expect(setQty).toHaveBeenCalledWith(
    expect.objectContaining({ product_id: '1', size_code: '1L', new_qty: 5, expected_qty: 3 }),
  ))
})

test('Live stock links to the stock check', () => {
  render(wrap(<StockPage />))
  expect(screen.getByRole('link', { name: 'Stock check' })).toHaveAttribute('href', '/stock/check')
})
