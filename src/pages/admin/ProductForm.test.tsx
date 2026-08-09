import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../../lib/queryClient'
import { ProductForm } from './ProductForm'

const create = vi.fn().mockResolvedValue({ ok: true })
const update = vi.fn().mockResolvedValue({ ok: true })
vi.mock('../../lib/products', async (orig) => ({
  ...(await orig<typeof import('../../lib/products')>()),
  useCreateProduct: () => ({ mutateAsync: create, isPending: false }),
  useUpdateProduct: () => ({ mutateAsync: update, isPending: false }),
  useDeleteProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function wrap(ui: React.ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

test('KC create form submits name + sizes', async () => {
  render(wrap(<ProductForm company="KC" onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText(/name/i), 'Carpet')
  await userEvent.click(screen.getByRole('checkbox', { name: '5L' }))
  await userEvent.click(screen.getByRole('button', { name: /save/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Carpet', company: 'KC', sizes: ['5L'] }),
  ))
})

test('KH form hides the size selector', () => {
  render(wrap(<ProductForm company="KH" onDone={() => {}} />))
  expect(screen.queryByRole('checkbox', { name: '5L' })).toBeNull()
})

test('shows the block reason when a save is refused', async () => {
  create.mockResolvedValueOnce({ ok: false, error_code: 'NAME_TAKEN' })
  render(wrap(<ProductForm company="KC" onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText(/name/i), 'Dup')
  await userEvent.click(screen.getByRole('checkbox', { name: '1L' }))
  await userEvent.click(screen.getByRole('button', { name: /save/i }))
  await waitFor(() => screen.getByText(/name.*taken|already exists/i))
})

test('colour-clear on edit sends colour_hex as empty string', async () => {
  render(wrap(
    <ProductForm
      company="KC"
      product={{ id: '1', name: 'X', colour_hex: '#123456', company: 'KC', sizes: ['1L'] }}
      onDone={() => {}}
    />
  ))
  await userEvent.click(screen.getByRole('button', { name: /clear/i }))
  await userEvent.click(screen.getByRole('button', { name: /save/i }))
  await waitFor(() => expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ colour_hex: '' }),
  ))
})

test('thrown error surfaces a message', async () => {
  create.mockRejectedValueOnce(new Error('boom'))
  render(wrap(<ProductForm company="KC" onDone={() => {}} />))
  await userEvent.type(screen.getByLabelText(/name/i), 'Test')
  await userEvent.click(screen.getByRole('checkbox', { name: '1L' }))
  await userEvent.click(screen.getByRole('button', { name: /save/i }))
  await waitFor(() => screen.getByText(/something went wrong/i))
})
