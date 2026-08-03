import { BrowserRouter } from 'react-router-dom'
import { useAuth } from './auth/useAuth'
import { LoginScreen } from './auth/LoginScreen'
import { LockGate } from './auth/LockGate'
import { Shell } from './app/Shell'
import { Spinner } from './app/Spinner'
import { DemoBanner } from './demo/DemoBanner'

export default function App() {
  const { status, verifyPin } = useAuth()
  if (status === 'loading') {
    return <div className="flex min-h-screen items-center justify-center"><Spinner label="Loading…" /></div>
  }
  if (status === 'anon') return <><LoginScreen /><DemoBanner /></>
  return (
    <BrowserRouter>
      <LockGate verifyPin={verifyPin}><Shell /></LockGate>
      <DemoBanner pad />
    </BrowserRouter>
  )
}
