import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NumberDialog } from './NumberDialog'

const open = (over: Partial<Parameters<typeof NumberDialog>[0]> = {}) => {
  const onSave = vi.fn(); const onCancel = vi.fn()
  render(<NumberDialog title="Change stock level" label="Floor 5L — boxes on the shelf" initial="12"
    confirmLabel="Save" min={0} onSave={onSave} onCancel={onCancel} {...over} />)
  return { onSave, onCancel, box: screen.getByLabelText(/floor 5l/i) as HTMLInputElement }
}

test('opens with the number selected, so typing replaces it', async () => {
  const { box } = open()
  expect(box).toHaveFocus()
  expect(box).toHaveValue('12')
  await userEvent.keyboard('8')
  expect(box).toHaveValue('8')
})

test('refuses anything that is not a whole number at or above the minimum', async () => {
  const { onSave, box } = open()
  for (const bad of ['', '-1', '2.5']) {
    await userEvent.clear(box)
    if (bad) await userEvent.type(box, bad)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of boxes (0 or more).')
  }
  expect(onSave).not.toHaveBeenCalled()
  await userEvent.clear(box); await userEvent.type(box, '0')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(0)
})

test('a manufacture needs at least one box', async () => {
  const { onSave, box } = open({ min: 1, initial: '' })
  await userEvent.type(box, '0{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a quantity of at least 1.')
  expect(onSave).not.toHaveBeenCalled()
})

test('Enter saves and Escape cancels', async () => {
  const { onSave, onCancel, box } = open()
  await userEvent.clear(box)
  await userEvent.type(box, '7{Enter}')
  expect(onSave).toHaveBeenCalledWith(7)
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalled()
})

test('shows what the server said and waits while it is busy', () => {
  open({ error: 'now 6 — re-check', busy: true })
  expect(screen.getByRole('alert')).toHaveTextContent('now 6 — re-check')
  expect(screen.getByRole('button', { name: /queued|save/i })).toBeDisabled()
})

test('refuses figures no shelf could hold, and anything that is not plain digits', async () => {
  const { onSave, box } = open()
  for (const bad of ['99999999999', '2000000000', '100001', '1e3', '0x10', ' 5 5']) {
    await userEvent.clear(box)
    await userEvent.type(box, bad)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
  }
  expect(onSave).not.toHaveBeenCalled()
  await userEvent.clear(box); await userEvent.type(box, '100000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith(100000)
})
