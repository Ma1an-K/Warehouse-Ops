import { useCallback } from 'react'
import { useDailyLock } from './useDailyLock'
import { PinEntry } from './PinEntry'

export function LockGate({ verifyPin, children }: {
  verifyPin: (pin: string) => Promise<boolean>
  children: React.ReactNode
}) {
  const { locked, unlock } = useDailyLock(verifyPin)
  // Stable, because PinEntry submits from an effect keyed on it: a new function
  // each render would re-send a full PIN for no reason.
  const submit = useCallback(async (pin: string) => ({ ok: await unlock(pin) }), [unlock])

  if (!locked) return <>{children}</>
  return <PinEntry title="Unlock" busyLabel="Unlocking…" submit={submit} />
}
