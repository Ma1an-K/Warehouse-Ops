import { Navigate } from 'react-router-dom'
import { useAuth, type AppUser } from '../auth/useAuth'

export function RequireRole({ allow, children }: {
  allow: AppUser['role'][]; children: React.ReactNode
}) {
  const { role } = useAuth()
  if (!role || !allow.includes(role)) return <Navigate to="/" replace />
  return <>{children}</>
}
