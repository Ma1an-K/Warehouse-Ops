import { useState } from 'react'
import { useChangeMyPin } from '../lib/settings'
import { useTheme } from '../lib/theme'

const MESSAGES: Record<string, string> = {
  WRONG_PIN: "That isn't your current PIN.",
  BAD_PIN: 'A PIN must be exactly 4 digits.',
  PIN_TAKEN: 'That PIN is already in use. Please choose another.',
  FORBIDDEN: "You're not signed in. Please log in again.",
}

const isPin = (s: string) => /^[0-9]{4}$/.test(s)
/** The login pad is digits only, so the fields refuse anything else as you type. */
const digitsOnly = (s: string) => s.replace(/\D/g, '').slice(0, 4)

export function SettingsPage() {
  const change = useChangeMyPin()
  const { theme, setTheme } = useTheme()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const mismatch = confirm.length === 4 && next.length === 4 && next !== confirm
  const ready = isPin(current) && isPin(next) && next === confirm

  const field = (label: string, value: string, set: (v: string) => void, aria: string) => (
    <label className="block text-sm">{label}
      <input aria-label={aria} type="password" inputMode="numeric" autoComplete="off" value={value}
        onChange={(e) => { set(digitsOnly(e.target.value)); setError(null); setNotice(null) }}
        className="field mt-1 block w-32 tracking-widest" /></label>
  )

  async function submit() {
    setError(null); setNotice(null)
    let r
    try {
      r = await change.mutateAsync({ current, next })
    } catch { setError('Something went wrong — try again.'); return }
    if (!r.ok) { setError(MESSAGES[r.error_code ?? ''] ?? 'Could not change your PIN.'); return }
    setNotice('PIN changed.')
    setCurrent(''); setNext(''); setConfirm('')
  }

  return (
    <div className="pb-8">
      <div className="page-head">
        <h1 className="page-title">Settings</h1>
      </div>

      <section className="card m-4 max-w-sm space-y-3 p-4">
        <h2 className="font-medium">Appearance</h2>
        <p className="text-sm muted">Dark suits the warehouse at night; System follows the phone.</p>
        <div className="segment" role="group" aria-label="theme">
          {(['light', 'dark', 'system'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)}
              className="capitalize">{t}</button>
          ))}
        </div>
      </section>

      <section className="card m-4 max-w-sm space-y-3 p-4">
        <h2 className="font-medium">Change your PIN</h2>
        {field('Current PIN', current, setCurrent, 'current pin')}
        {field('New PIN', next, setNext, 'new pin')}
        {field('Confirm new PIN', confirm, setConfirm, 'confirm pin')}

        {mismatch && <p role="alert" className="text-[var(--danger)]">The two new PINs don't match.</p>}
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        {notice && <p className="text-[var(--accent-ink)]">{notice}</p>}

        <button type="button" onClick={submit} disabled={!ready || change.isPending}
          className="btn btn-primary">
          {change.isPending ? 'Changing…' : 'Change PIN'}
        </button>
      </section>
    </div>
  )
}
