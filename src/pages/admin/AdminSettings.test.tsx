import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../../lib/queryClient'
import { AdminSettings } from './AdminSettings'

vi.mock('../../lib/products', async (orig) => ({
  ...(await orig<typeof import('../../lib/products')>()),
  useProducts: (company: string) => ({
    data: company === 'EW'
      ? [{ id: '1', name: 'Neutral Floor Wash', colour_hex: '#1188ff', company: 'EW', sizes: ['5L'] }]
      : [{ id: '2', name: 'Magic Spray', colour_hex: null, company: 'EM', sizes: [] }],
    isLoading: false,
  }),
}))

// Admin settings opens on Users; these tests are about the product catalogue.
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' }, role: 'owner' }) }))
vi.mock('../../lib/users', () => ({
  useManagedUsers: () => ({ data: [], isLoading: false, error: null }),
  useCreateUser: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetUserRole: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetUserPin: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetUserActive: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>

const openCatalogue = () => userEvent.click(screen.getByRole('button', { name: 'Enzyme Wizard' }))

test('switching company closes an open product form', async () => {
  render(wrap(<AdminSettings />))
  await openCatalogue()
  await userEvent.click(screen.getByRole('button', { name: /Neutral Floor Wash/ }))
  expect(screen.getByLabelText(/name/i)).toHaveValue('Neutral Floor Wash')

  await userEvent.click(screen.getByRole('button', { name: /enzyme magic/i }))
  // The Enzyme Wizard product must not still be open over the Enzyme Magic tab.
  expect(screen.queryByDisplayValue('Neutral Floor Wash')).toBeNull()
  expect(screen.getByRole('button', { name: /Magic Spray/ })).toBeInTheDocument()
})
