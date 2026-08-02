import { render, screen } from '@testing-library/react'
import App from '../App'
import { AuthContext } from '../auth/useAuth'

test('renders app without crashing (anon state shows login)', () => {
  render(
    <AuthContext.Provider value={{
      user: null, role: null, status: 'anon',
      loginWithPin: async () => ({ ok: true }),
      logout: async () => {},
      verifyPin: async () => true,
    }}>
      <App />
    </AuthContext.Provider>,
  )
  expect(screen.getByText('Enter your PIN')).toBeInTheDocument()
})
