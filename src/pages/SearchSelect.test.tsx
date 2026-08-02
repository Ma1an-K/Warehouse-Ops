import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { SearchSelect } from './SearchSelect'

const OPTIONS = [
  { value: 'p1', label: 'Citrus Degreaser Cleaner' },
  { value: 'p2', label: 'Neutral Floor Wash' },
  { value: 'p3', label: 'Toilet Bowl Gel Cleaner' },
]

function Harness() {
  const [value, setValue] = useState('')
  return <SearchSelect label="product" value={value} options={OPTIONS} onChange={setValue} />
}

test('opens, filters by typing, and selects', async () => {
  render(<Harness />)
  const trigger = screen.getByRole('button', { name: 'product' })
  expect(trigger).toHaveTextContent('Select…')

  await userEvent.click(trigger)
  expect(screen.getAllByRole('option')).toHaveLength(3)

  await userEvent.type(screen.getByRole('searchbox', { name: /search product/i }), 'floor')
  expect(screen.getAllByRole('option')).toHaveLength(1)

  await userEvent.click(screen.getByRole('option', { name: 'Neutral Floor Wash' }))
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getByRole('button', { name: 'product' })).toHaveTextContent('Neutral Floor Wash')
})

test('says so when nothing matches, and Escape closes without selecting', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'product' }))
  await userEvent.type(screen.getByRole('searchbox', { name: /search product/i }), 'zzz')
  expect(screen.getByText('No matches.')).toBeInTheDocument()

  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getByRole('button', { name: 'product' })).toHaveTextContent('Select…')
})
