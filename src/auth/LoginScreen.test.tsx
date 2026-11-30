import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LoginScreen } from './LoginScreen'

const loginWithPin = vi.fn()
vi.mock('./useAuth', () => ({ useAuth: () => ({ loginWithPin }) }))

const typePin = async (pin: string) => {
  for (const d of pin) await userEvent.click(screen.getByRole('button', { name: d }))
}

beforeEach(() => { loginWithPin.mockReset() })

test('a wrong PIN clears the pad and says so', async () => {
  loginWithPin.mockResolvedValue({ ok: false })
  render(<LoginScreen />)
  await typePin('1234')
  expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect PIN')
})

// Too many wrong PINs is not a wrong PIN. Saying "Incorrect PIN" here would
// send someone typing a PIN they know is right, over and over, against a door
// that is closed for a reason nobody told them.
test('a rate-limited login says to wait, and how long', async () => {
  loginWithPin.mockResolvedValue({ ok: false, retryAfter: 8 * 60 })
  render(<LoginScreen />)
  await typePin('1234')
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/Too many attempts/i)
  expect(alert).toHaveTextContent(/8 minutes/)
  expect(alert).not.toHaveTextContent(/Incorrect PIN/)
})

test('a wait under a minute is rounded up rather than shown as zero', async () => {
  loginWithPin.mockResolvedValue({ ok: false, retryAfter: 12 })
  render(<LoginScreen />)
  await typePin('1234')
  expect(await screen.findByRole('alert')).toHaveTextContent(/1 minute\b/)
})

test('an unreachable server says so instead of freezing the pad', async () => {
  // What a CORS failure or a dropped connection actually looks like: a rejected
  // promise. This used to leave four filled dots and no message at all.
  loginWithPin.mockRejectedValue(new TypeError('Failed to fetch'))
  render(<LoginScreen />)
  await typePin('0904')
  expect(await screen.findByRole('alert')).toHaveTextContent(/Can't reach the server/)
})

test('a correct PIN says nothing — the app takes over', async () => {
  loginWithPin.mockResolvedValue({ ok: true })
  render(<LoginScreen />)
  await typePin('0904')
  expect(loginWithPin).toHaveBeenCalledWith('0904')
  expect(screen.queryByRole('alert')).toBeNull()
})

// Office staff sign in at a desk. Typing the PIN has to work.
test('a PIN typed on the keyboard signs in', async () => {
  loginWithPin.mockResolvedValue({ ok: true })
  render(<LoginScreen />)
  await userEvent.keyboard('0904')
  expect(loginWithPin).toHaveBeenCalledWith('0904')
})

test('backspace corrects a mistyped digit', async () => {
  loginWithPin.mockResolvedValue({ ok: true })
  render(<LoginScreen />)
  await userEvent.keyboard('097{Backspace}04')
  expect(loginWithPin).toHaveBeenCalledWith('0904')
})

test('shows that it is working while the request is in flight', async () => {
  let settle: (v: { ok: boolean }) => void = () => {}
  loginWithPin.mockReturnValue(new Promise((res) => { settle = res }))
  render(<LoginScreen />)
  await typePin('0904')

  // Between the fourth digit and the app appearing there is a round trip; the
  // screen has to say something or it reads as frozen.
  expect(screen.getByRole('status')).toHaveTextContent('Signing in…')
  expect(screen.getByRole('button', { name: '1' })).toBeDisabled()

  settle({ ok: true })
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
})
