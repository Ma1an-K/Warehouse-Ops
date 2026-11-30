import { render, screen } from '@testing-library/react'
import App from '../App'
import { AuthContext, type AuthState } from '../auth/useAuth'

const auth = (status: AuthState['status']): AuthState => ({
  user: status === 'authed' ? { id: '1', name: 'Sam', role: 'employee' } : null,
  role: status === 'authed' ? 'employee' : null,
  status,
  loginWithPin: async () => ({ ok: true }),
  logout: async () => {},
  verifyPin: async () => true,
})

afterEach(() => { window.history.replaceState({}, '', '/') })

test('renders app without crashing (anon state shows login)', () => {
  render(<AuthContext.Provider value={auth('anon')}><App /></AuthContext.Provider>)
  expect(screen.getByText('Enter your PIN')).toBeInTheDocument()
})
