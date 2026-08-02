import { createContext, useContext } from 'react'

export type AppUser = { id: string; name: string; role: 'employee' | 'admin' | 'owner' }
export type AuthState = {
  user: AppUser | null
  role: AppUser['role'] | null
  status: 'loading' | 'authed' | 'anon'
  /** `retryAfter` is seconds, and is set only when the attempt was rate limited. */
  loginWithPin: (pin: string) => Promise<{ ok: boolean; retryAfter?: number }>
  logout: () => Promise<void>
  verifyPin: (pin: string) => Promise<boolean>
}
export const AuthContext = createContext<AuthState | null>(null)
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
