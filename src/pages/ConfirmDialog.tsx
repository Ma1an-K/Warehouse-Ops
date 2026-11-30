export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel, busy, irreversible = false }: {
  title: string; body: React.ReactNode; confirmLabel: string
  onConfirm: () => void; onCancel: () => void
  /** While the answer is being sent: the confirm button waits. */
  busy?: boolean
  /**
   * For a step that can't be undone: opens with Cancel focused, so a keyboard
   * lands on the safe answer, and Escape backs out. While busy, neither Cancel
   * nor Escape closes it, so it can't vanish mid-send. Off for dialogs that
   * hold a form, whose first field wants the focus and whose typing Escape
   * would lose; those can still be closed while busy.
   */
  irreversible?: boolean
}) {
  const locked = irreversible && busy
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4" role="dialog" aria-modal="true"
      aria-label={title} onKeyDown={irreversible ? (e) => { if (e.key === 'Escape' && !locked) onCancel() } : undefined}>
      <div className="card w-full max-w-sm p-4 shadow-xl">
        <h2 className="mb-2 text-lg font-semibold">{title}</h2>
        <div className="mb-4 text-sm">{body}</div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={locked} className="btn btn-ghost" autoFocus={irreversible}>Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy}
            className="btn btn-primary">{busy ? 'Queued…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
