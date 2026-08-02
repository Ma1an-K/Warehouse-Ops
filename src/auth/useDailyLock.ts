import { useCallback, useState } from 'react'

const KEY = 'ew_last_unlock'
function melbourneToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date())
}

/**
 * Records that the person at this device has proved who they are today.
 *
 * Signing in counts. Without this, logging in with a PIN was immediately
 * followed by the lock screen asking for the same PIN again, because the only
 * thing that ever set this was the lock screen itself.
 */
export function markUnlocked(): void {
  localStorage.setItem(KEY, melbourneToday())
}

export function useDailyLock(verifyPin?: (pin: string) => Promise<boolean>) {
  const [locked, setLocked] = useState(() => localStorage.getItem(KEY) !== melbourneToday())

  const unlock = useCallback(async (pin: string) => {
    const ok = verifyPin ? await verifyPin(pin) : true
    if (ok) { markUnlocked(); setLocked(false) }
    return ok
  }, [verifyPin])

  return { locked, unlock }
}
