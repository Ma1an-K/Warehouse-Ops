import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BookDialog } from './BookDialog'

function dialog(over: Partial<Parameters<typeof BookDialog>[0]> = {}) {
  const props = { customer: 'Vale Street', initial: { freightCompany: null, carrier: '' }, onBook: vi.fn(), onCancel: vi.fn(), ...over }
  render(<BookDialog {...props} />)
  return props
}
const company = (name: string) => screen.getByRole('radio', { name })

test('offers every Freight company and a Carrier, both empty, and books with nothing known', async () => {
  const { onBook } = dialog()
  for (const name of ['Freight broker 1', 'Freight broker 2', 'Freight broker 3', 'Post', 'Our driver', 'Other']) {
    expect(company(name)).not.toBeChecked()
  }
  expect(screen.getByLabelText('Carrier')).toHaveValue('')
  await userEvent.click(screen.getByRole('button', { name: 'Booked' }))
  expect(onBook).toHaveBeenCalledWith({ freightCompany: null, carrier: '' })
})

test('books with the Freight company and Carrier chosen', async () => {
  const { onBook } = dialog()
  await userEvent.click(company('Freight broker 2'))
  await userEvent.type(screen.getByLabelText('Carrier'), 'Hi-Trans')
  await userEvent.click(screen.getByRole('button', { name: 'Booked' }))
  expect(onBook).toHaveBeenCalledWith({ freightCompany: 'Freight broker 2', carrier: 'Hi-Trans' })
})

test('opens pre-filled, and a pre-filled choice can be changed or cleared', async () => {
  const { onBook } = dialog({ initial: { freightCompany: 'Freight broker 1', carrier: 'Carrier A' } })
  expect(company('Freight broker 1')).toBeChecked()
  expect(screen.getByLabelText('Carrier')).toHaveValue('Carrier A')
  await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(company('Freight broker 1')).not.toBeChecked()
  expect(screen.getByLabelText('Carrier')).toHaveValue('')
  await userEvent.click(screen.getByRole('button', { name: 'Booked' }))
  expect(onBook).toHaveBeenCalledWith({ freightCompany: null, carrier: '' })
})

test('Our driver needs no name: the Carrier goes away', async () => {
  const { onBook } = dialog({ initial: { freightCompany: 'Freight broker 1', carrier: 'Carrier A' } })
  await userEvent.click(company('Our driver'))
  expect(screen.queryByLabelText('Carrier')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Booked' }))
  expect(onBook).toHaveBeenCalledWith({ freightCompany: 'Our driver', carrier: '' })
})

test('from a keyboard: the Carrier takes typing and Enter books; Escape cancels', async () => {
  const { onBook, onCancel } = dialog({ initial: { freightCompany: 'Freight broker 3', carrier: '' } })
  await userEvent.type(screen.getByLabelText('Carrier'), 'Carrier C{Enter}')
  expect(onBook).toHaveBeenCalledWith({ freightCompany: 'Freight broker 3', carrier: 'Carrier C' })
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalled()
})

test('shows what went wrong, and waits while busy', () => {
  dialog({ busy: true, error: "Couldn't book. Try again." })
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't book. Try again.")
  expect(screen.getByRole('button', { name: 'Queued…' })).toBeDisabled()
})
