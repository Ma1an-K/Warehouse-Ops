import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsPage } from './SettingsPage'

const change = vi.fn()
vi.mock('../lib/settings', () => ({ useChangeMyPin: () => ({ mutateAsync: change, isPending: false }) }))

beforeEach(() => { change.mockReset(); change.mockResolvedValue({ ok: true }) })

const fill = async (current: string, next: string, confirm: string) => {
  await userEvent.type(screen.getByLabelText('current pin'), current)
  await userEvent.type(screen.getByLabelText('new pin'), next)
  await userEvent.type(screen.getByLabelText('confirm pin'), confirm)
}

test('the button stays disabled until all three PINs are complete', async () => {
  render(<SettingsPage />)
  const button = () => screen.getByRole('button', { name: /change pin/i })
  expect(button()).toBeDisabled()
  await userEvent.type(screen.getByLabelText('current pin'), '1357')
  expect(button()).toBeDisabled()
  await userEvent.type(screen.getByLabelText('new pin'), '2468')
  expect(button()).toBeDisabled()
  await userEvent.type(screen.getByLabelText('confirm pin'), '2468')
  expect(button()).toBeEnabled()
})

test('the fields accept only four digits', async () => {
  render(<SettingsPage />)
  await userEvent.type(screen.getByLabelText('new pin'), '12ab3456')
  expect(screen.getByLabelText('new pin')).toHaveValue('1234') // letters dropped, capped at 4
})

test('a mismatch is reported and blocks the change', async () => {
  render(<SettingsPage />)
  await fill('1357', '2468', '2469')
  expect(screen.getByRole('alert')).toHaveTextContent(/two new PINs don't match/i)
  expect(screen.getByRole('button', { name: /change pin/i })).toBeDisabled()
})

test('a successful change sends both PINs, confirms, and clears the fields', async () => {
  render(<SettingsPage />)
  await fill('1357', '2468', '2468')
  await userEvent.click(screen.getByRole('button', { name: /change pin/i }))
  await waitFor(() => expect(change).toHaveBeenCalledWith({ current: '1357', next: '2468' }))
  expect(await screen.findByText('PIN changed.')).toBeInTheDocument()
  expect(screen.getByLabelText('current pin')).toHaveValue('')
  expect(screen.getByLabelText('new pin')).toHaveValue('')
})

test.each([
  ['WRONG_PIN', /isn't your current PIN/i],
  ['BAD_PIN', /exactly 4 digits/i],
  ['PIN_TAKEN', /already in use/i],
  ['FORBIDDEN', /not signed in/i],
])('%s renders its message', async (code, re) => {
  change.mockResolvedValue({ ok: false, error_code: code })
  render(<SettingsPage />)
  await fill('1357', '2468', '2468')
  await userEvent.click(screen.getByRole('button', { name: /change pin/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent(re)
})
