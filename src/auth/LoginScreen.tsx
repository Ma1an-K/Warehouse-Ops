import { useAuth } from './useAuth'
import { PinEntry } from './PinEntry'

export function LoginScreen() {
  const { loginWithPin } = useAuth()
  return <PinEntry title="Enter your PIN" busyLabel="Signing in…" submit={loginWithPin} />
}
