/**
 * A progress indicator, not decoration: it is the only thing telling a worker
 * the tap registered while the network is slow.
 */
export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm muted">
      <span className="spinner" aria-hidden="true" />
      {label}
    </span>
  )
}
