import { useEffect, useState } from 'react'
import { PinPad } from './PinPad'
import { Spinner } from '../app/Spinner'

const PIN_LENGTH = 4

/** Seconds as something a person waiting at the pad can act on. */
function waitFor(seconds: number): string {
  // Always at least a minute: "try again in 0 minutes" reads as a bug, and
  // rounding up is the honest direction to be wrong in.
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return minutes === 1 ? '1 minute' : `${minutes} minutes`
}

export type PinResult = { ok: boolean; retryAfter?: number }

/**
 * A PIN pad that checks the PIN with the server and says what happened.
 *
 * Signing in and the daily unlock are the same screen from where the person
 * stands: four digits, a round trip, then either the app or a reason. They used
 * to be two components, and only one of them said anything while it waited —
 * the unlock screen, the one staff see every morning, sat silent with the pad
 * still live. One component, so the two cannot drift apart again.
 */
export function PinEntry({ title, busyLabel, submit }: {
  title: string
  /** What the spinner says while the request is in flight. */
  busyLabel: string
  /**
   * Checks the PIN. A rejected promise — server down, CORS, no network — is
   * reported as unreachable; `retryAfter` is seconds, set only when rate limited.
   */
  submit: (pin: string) => Promise<PinResult>
}) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<'pin' | 'unreachable' | null>(null)
  const [blockedFor, setBlockedFor] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (pin.length !== PIN_LENGTH) return
    setBusy(true)
    // A rejected request used to leave this screen frozen with four filled dots
    // and nothing said. Whatever happens, the pad has to come back and say why.
    submit(pin)
      .then((r) => {
        if (r.ok) return
        setPin('')
        if (r.retryAfter !== undefined) { setBlockedFor(r.retryAfter); setError(null) }
        else setError('pin')
      })
      .catch(() => { setError('unreachable'); setPin('') })
      .finally(() => setBusy(false))
  }, [pin, submit])

  return (
    <div className="mx-auto flex min-h-screen max-w-xs flex-col justify-center gap-8 p-6">
      {/* The logo lives in the tab and on the home screen; this screen stays bare. */}
      <h1 className="page-title text-center">{title}</h1>
      <div className="flex justify-center gap-3">
        {Array.from({ length: PIN_LENGTH }).map((_, i) => (
          <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-[var(--accent)]' : 'bg-[var(--line-strong)]'}`} />
        ))}
      </div>
      {/* Between the fourth digit and the app appearing there is a round trip to
          Sydney and a second query; without this the screen looks frozen. */}
      {busy && <div className="flex justify-center"><Spinner label={busyLabel} /></div>}

      {blockedFor !== null ? (
        <p role="alert" className="text-center text-[var(--danger)]">
          Too many attempts. Try again in {waitFor(blockedFor)}, or ask someone who is already signed in.
        </p>
      ) : error && (
        <p role="alert" className="text-center text-[var(--danger)]">
          {error === 'pin'
            ? 'Incorrect PIN'
            : "Can't reach the server. Check the connection and try again."}
        </p>
      )}
      <PinPad disabled={busy}
        onDigit={(d) => { setError(null); setBlockedFor(null); setPin((p) => (p.length < PIN_LENGTH ? p + d : p)) }}
        onDelete={() => setPin((p) => p.slice(0, -1))} />
    </div>
  )
}
