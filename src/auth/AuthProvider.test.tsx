import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './useAuth'
import { demoPin, resetWorld } from '../demo/client'

// No mocking: the demo's backend IS the in-memory one, so these exercise the
// real sign-in path rather than a stand-in for it.
beforeEach(() => { resetWorld(); localStorage.clear() })

function Probe() {
  const { user, status, loginWithPin } = useAuth()
  return (
    <div>
      <span>status:{status}</span>
      <span>user:{user?.name ?? 'none'}</span>
      <button onClick={() => void loginWithPin(demoPin)}>login</button>
      <button onClick={() => void loginWithPin('0000')}>bad login</button>
    </div>
  )
}

test('the demo PIN signs you in as the owner', async () => {
  render(<AuthProvider><Probe /></AuthProvider>)
  await waitFor(() => screen.getByText('status:anon'))
  await userEvent.click(screen.getByText('login'))
  await waitFor(() => screen.getByText('status:authed'))
  expect(screen.queryByText('user:none')).toBeNull()
})

test('a wrong PIN leaves you outside', async () => {
  render(<AuthProvider><Probe /></AuthProvider>)
  await waitFor(() => screen.getByText('status:anon'))
  await userEvent.click(screen.getByText('bad login'))
  await waitFor(() => screen.getByText('status:anon'))
  expect(screen.getByText('user:none')).toBeInTheDocument()
})

test('signing in counts as the day’s unlock, so the PIN is not asked for twice', async () => {
  render(<AuthProvider><Probe /></AuthProvider>)
  await waitFor(() => screen.getByText('status:anon'))
  await userEvent.click(screen.getByText('login'))
  await waitFor(() => screen.getByText('status:authed'))

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date())
  expect(localStorage.getItem('kc_last_unlock')).toBe(today)
})

test('the app never stops on the loading screen', async () => {
  // Production hit a deadlock here — the auth callback called back into
  // supabase.auth while it held a lock. The demo cannot deadlock, but the
  // guarantee is worth keeping: status must always leave 'loading'.
  render(<AuthProvider><Probe /></AuthProvider>)
  await waitFor(() => expect(screen.queryByText('status:loading')).toBeNull())
})
