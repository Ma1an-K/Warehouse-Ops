import { render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../../lib/queryClient'
import { ProductCatalog } from './ProductCatalog'

vi.mock('../../lib/products', async (orig) => ({
  ...(await orig<typeof import('../../lib/products')>()),
  useProducts: () => ({
    data: [{ id: '1', name: 'Floor', colour_hex: '#1188ff', company: 'EW', sizes: ['1L', '5L'] }],
    isLoading: false,
  }),
}))

test('renders products with name and sizes', async () => {
  render(<QueryClientProvider client={queryClient}><ProductCatalog company="EW" /></QueryClientProvider>)
  await waitFor(() => screen.getByText('Floor'))
  expect(screen.getByText(/1L/)).toBeInTheDocument()
  expect(screen.getByText(/5L/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /add product/i })).toBeInTheDocument()
})
