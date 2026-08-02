import { useState } from 'react'
import { useDailyLock } from './useDailyLock'
import { PinPad } from './PinPad'

export function LockGate({ verifyPin, children }: {
  verifyPin: (pin: string) => Promise<boolean>
  children: React.ReactNode
}) {
  const { locked, unlock } = useDailyLock(verifyPin)
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)

  if (!locked) return <>{children}</>

  const submit = async (next: string) => {
    if (next.length < 4) { setPin(next); return }
    const ok = await unlock(next)
    if (!ok) { setError(true); setPin('') }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-xs flex-col justify-center gap-8 p-6">
      <h1 className="text-center text-xl font-bold">Unlock</h1>
      {error && <p className="text-center text-[var(--danger)]">Incorrect PIN</p>}
      <PinPad
        onDigit={(d) => { setError(false); void submit(pin + d) }}
        onDelete={() => setPin((p) => p.slice(0, -1))} />
    </div>
  )
}
