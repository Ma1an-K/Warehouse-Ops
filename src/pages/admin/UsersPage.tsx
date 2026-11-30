import { useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import {
  useManagedUsers, useCreateUser, useSetUserRole, useSetUserPin, useSetUserActive, useSetWrappedAlerts,
  type ManagedUser, type Role,
} from '../../lib/users'
import { ConfirmDialog } from '../ConfirmDialog'

const MESSAGES: Record<string, string> = {
  FORBIDDEN: 'You do not have permission to do that.',
  LAST_OWNER: 'This is the only owner left. Appoint another owner first.',
  NAME_REQUIRED: 'Enter a name.',
  BAD_PIN: 'A PIN must be exactly 4 digits.',
  BAD_ROLE: 'Pick a role.',
  PIN_TAKEN: 'That PIN is already in use. Choose another.',
  AUTH_FAILED: 'Could not create the sign-in for that person. Try again.',
  CREATE_FAILED: 'Could not create that user. Try again.',
}

const message = (code?: string) => MESSAGES[code ?? ''] ?? 'Something went wrong — try again.'

/** RPCs that return void raise instead of returning a code; read it off the error. */
function raised(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  if (text.includes('LAST_OWNER')) return 'LAST_OWNER'
  if (text.includes('FORBIDDEN')) return 'FORBIDDEN'
  return 'CREATE_FAILED'
}

const digits = (s: string) => s.replace(/\D/g, '').slice(0, 4)
const ROLE_LABEL: Record<Role, string> = { employee: 'Employee', admin: 'Admin', owner: 'Owner' }

function CreateUserDialog({ canAppointOwner, onDone }: {
  canAppointOwner: boolean; onDone: () => void
}) {
  const create = useCreateUser()
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [role, setRole] = useState<Role>('employee')
  const [error, setError] = useState<string | null>(null)

  const ready = name.trim().length > 0 && /^\d{4}$/.test(pin)

  async function submit() {
    setError(null)
    let r
    try {
      r = await create.mutateAsync({ name: name.trim(), pin, role })
    } catch { setError(message()); return }
    if (!r.ok) { setError(message(r.error_code)); return }
    onDone()
  }

  return (
    <ConfirmDialog
      title="Create user"
      confirmLabel={ready ? 'Create user' : 'Fill in name and PIN'}
      busy={create.isPending}
      onCancel={onDone}
      onConfirm={() => { if (ready) submit() }}
      body={
        <div className="space-y-3">
          <label className="block"><span className="field-label">Name</span>
            <input aria-label="name" value={name} onChange={(e) => { setName(e.target.value); setError(null) }}
              className="field mt-1 w-full" /></label>

          <label className="block"><span className="field-label">PIN</span>
            <input aria-label="pin" inputMode="numeric" value={pin}
              onChange={(e) => { setPin(digits(e.target.value)); setError(null) }}
              className="field num mt-1 w-full tracking-widest" /></label>
          <p className="text-xs muted">4 digits. This is what they type to sign in.</p>

          <div>
            <p className="field-label mb-1">Role</p>
            <div role="group" aria-label="role" className="flex flex-wrap gap-2">
              {(['employee', 'admin', ...(canAppointOwner ? ['owner' as const] : [])] as Role[]).map((r) => (
                <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}
                  className={`pill ${role === r ? 'pill-active' : ''}`}>{ROLE_LABEL[r]}</button>
              ))}
            </div>
            <p className="mt-1 text-xs muted">
              {role === 'employee'
                ? 'Sees orders, stock, manufacturing and their own shifts.'
                : 'Also sees the office section: reports, sales and settings.'}
            </p>
          </div>

          {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        </div>
      } />
  )
}

function UserRow({ user, isOwner, meId }: { user: ManagedUser; isOwner: boolean; meId?: string }) {
  const setRole = useSetUserRole()
  const setPin = useSetUserPin()
  const setActive = useSetUserActive()
  const setAlerts = useSetWrappedAlerts()
  const [shown, setShown] = useState(false)
  const [editingPin, setEditingPin] = useState(false)
  const [draftPin, setDraftPin] = useState('')
  const [error, setError] = useState<string | null>(null)

  // The database refuses these anyway; disabling them here saves a worker from
  // pressing a button that can only fail.
  const senior = user.role === 'admin' || user.role === 'owner'
  const mayManage = isOwner || !senior
  const isMe = user.id === meId

  async function run(fn: () => Promise<unknown>) {
    setError(null)
    try { await fn() } catch (e) { setError(message(raised(e))) }
  }

  async function savePin() {
    setError(null)
    const r = await setPin.mutateAsync({ id: user.id, pin: draftPin })
    if (!r.ok) { setError(message(r.error_code)); return }
    setEditingPin(false); setDraftPin(''); setShown(true)
  }

  return (
    <li className={`card p-3 ${user.active ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">
            {user.name}
            {isMe && <span className="ml-2 text-xs muted">you</span>}
          </p>
          <p className="mt-0.5 flex items-center gap-2 text-xs">
            <span className="badge badge-neutral">{ROLE_LABEL[user.role]}</span>
            {!user.active && <span className="badge badge-warn">Inactive</span>}
            {!user.can_log_in && <span className="badge badge-warn">Cannot sign in</span>}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="num text-sm" aria-label={`pin for ${user.name}`}>
            {user.pin ? (shown ? user.pin : '••••') : <span className="muted">not set</span>}
          </span>
          {user.pin && (
            <button type="button" onClick={() => setShown((v) => !v)}
              aria-label={`${shown ? 'hide' : 'show'} PIN for ${user.name}`}
              className="btn btn-ghost btn-sm">{shown ? 'Hide' : 'Show'}</button>
          )}
        </div>
      </div>

      {/* A preference, not a permission: any admin sets anyone's, so it sits
          outside the controls an admin may be refused. */}
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
        <span className="text-sm">
          Wrapped alerts
          <span className="block text-xs muted">A notice in the app when someone else wraps an Order.</span>
        </span>
        <button type="button" role="switch" aria-checked={user.wrapped_alerts}
          aria-label={`Wrapped alerts for ${user.name}`} disabled={setAlerts.isPending}
          onClick={() => run(() => setAlerts.mutateAsync({ id: user.id, on: !user.wrapped_alerts }))}
          className="switch" />
      </div>

      {mayManage && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
          <div role="group" aria-label={`role for ${user.name}`} className="flex flex-wrap gap-2">
            {(['employee', 'admin', ...(isOwner ? ['owner' as const] : [])] as Role[]).map((r) => (
              <button key={r} type="button" aria-pressed={user.role === r}
                disabled={setRole.isPending || user.role === r}
                onClick={() => run(() => setRole.mutateAsync({ id: user.id, role: r }))}
                className={`pill ${user.role === r ? 'pill-active' : ''}`}>{ROLE_LABEL[r]}</button>
            ))}
          </div>

          <button type="button" onClick={() => { setEditingPin(true); setDraftPin('') }}
            className="btn btn-secondary btn-sm ml-auto">Change PIN</button>

          <button type="button" disabled={setActive.isPending}
            onClick={() => run(() => setActive.mutateAsync({ id: user.id, active: !user.active }))}
            className={`btn btn-sm ${user.active ? 'btn-danger' : 'btn-plain'}`}>
            {user.active ? 'Deactivate' : 'Reactivate'}
          </button>
        </div>
      )}

      {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}

      {editingPin && (
        <ConfirmDialog
          title={`New PIN for ${user.name}`}
          confirmLabel="Set PIN"
          busy={setPin.isPending}
          onCancel={() => { setEditingPin(false); setError(null) }}
          onConfirm={savePin}
          body={
            <div className="space-y-2">
              <label className="block"><span className="field-label">PIN</span>
                <input aria-label="new pin" inputMode="numeric" value={draftPin}
                  onChange={(e) => { setDraftPin(digits(e.target.value)); setError(null) }}
                  className="field num mt-1 w-full tracking-widest" /></label>
              <p className="text-xs muted">4 digits. They sign in with this from now on.</p>
              {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
            </div>
          } />
      )}
    </li>
  )
}

export function UsersPage() {
  const { user, role } = useAuth()
  const isAdmin = role === 'admin' || role === 'owner'
  const isOwner = role === 'owner'
  const { data: users, isLoading, error } = useManagedUsers(isAdmin)
  const [creating, setCreating] = useState(false)

  if (!isAdmin) return <p className="p-4 muted">Only admins can manage users.</p>

  return (
    <div className="space-y-4 p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm muted">
          {users ? `${users.filter((u) => u.active).length} active` : ''}
        </p>
        <button type="button" onClick={() => setCreating(true)} className="btn btn-primary btn-sm">
          + Create user
        </button>
      </div>

      {isLoading && <p className="muted">Loading…</p>}
      {error && <p role="alert" className="text-[var(--danger)]">Could not load users.</p>}

      <ul className="space-y-2">
        {(users ?? []).map((u) => (
          <UserRow key={u.id} user={u} isOwner={isOwner} meId={user?.id} />
        ))}
      </ul>

      {creating && <CreateUserDialog canAppointOwner={isOwner} onDone={() => setCreating(false)} />}
    </div>
  )
}
