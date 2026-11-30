import { formatPct, type Change } from '../../lib/sales'

/**
 * A movement against the previous period. Direction is carried by the arrow and
 * the word, never by colour alone.
 */
export function Delta({ change, was }: { change: Change; was: string }) {
  if (change.pct === null) {
    return <span className="muted">{change.diff === 0 ? 'None before either' : `Up from none`}</span>
  }
  const level = Math.abs(change.pct) < 1 && change.diff === 0
  if (level) return <span className="muted">No change from {was}</span>
  const up = change.diff > 0
  return (
    <span>
      <span className={`font-semibold ${up ? 'sales-up' : 'sales-down'}`}>
        <span aria-hidden="true">{up ? '▲' : '▼'}</span>
        <span className="sr-only">{up ? 'up' : 'down'}</span> {formatPct(change.pct)}
      </span>{' '}
      <span className="muted">from {was}</span>
    </span>
  )
}
