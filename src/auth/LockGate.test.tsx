import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LockGate } from './LockGate'

const typePin = async (pin: string) => {
  for (const d of pin) await userEvent.click(screen.getByRole('button', { name: d }))
}

beforeEach(() => { localStorage.clear() })

test('shows that it is working while the PIN is being checked', async () => {
  let settle: (ok: boolean) => void = () => {}
  const verifyPin = vi.fn(() => new Promise<boolean>((res) => { settle = res }))
  render(<LockGate verifyPin={verifyPin}><p>the app</p></LockGate>)
  await typePin('0904')

  // The unlock screen is the one staff see every morning. It makes the same
  // round trip as signing in, and used to make it in silence: no spinner, the
  // pad still live, nothing to say the fourth digit had registered.
  expect(screen.getByRole('status')).toHaveTextContent('Unlocking…')
  expect(screen.getByRole('button', { name: '1' })).toBeDisabled()

  settle(true)
  expect(await screen.findByText('the app')).toBeInTheDocument()
})

test('a wrong PIN says so and clears the pad', async () => {
  const verifyPin = vi.fn().mockResolvedValue(false)
  render(<LockGate verifyPin={verifyPin}><p>the app</p></LockGate>)
  await typePin('1234')
  expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect PIN')
  expect(screen.queryByText('the app')).toBeNull()
  // The pad is live again, and starts from nothing.
  expect(screen.getByRole('button', { name: '1' })).toBeEnabled()
  await typePin('0904')
  expect(verifyPin).toHaveBeenLastCalledWith('0904')
})

test('an unreachable server says so instead of freezing the pad', async () => {
  const verifyPin = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
  render(<LockGate verifyPin={verifyPin}><p>the app</p></LockGate>)
  await typePin('0904')
  expect(await screen.findByRole('alert')).toHaveTextContent(/Can't reach the server/)
  await waitFor(() => expect(screen.getByRole('button', { name: '1' })).toBeEnabled())
})
