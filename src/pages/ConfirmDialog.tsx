export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel, busy }: {
  title: string; body: React.ReactNode; confirmLabel: string
  onConfirm: () => void; onCancel: () => void; busy?: boolean
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4" role="dialog" aria-modal="true">
      <div className="card w-full max-w-sm p-4 shadow-xl">
        <h2 className="mb-2 text-lg font-semibold">{title}</h2>
        <div className="mb-4 text-sm">{body}</div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy}
            className="btn btn-primary">{busy ? 'Queued…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
