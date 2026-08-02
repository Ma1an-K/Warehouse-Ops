import { useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { demoPin } from './client'

/**
 * A quiet strip at the foot of the screen saying what this is.
 *
 * It sits at the bottom rather than the top because the app's own header is
 * sticky and a second bar above it would eat the small screen this is designed
 * for. Dismissible, because after the first minute it has said its piece.
 */
export function DemoBanner() {
  const [shown, setShown] = useState(true)
  if (!shown) return null

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] border-t border-[var(--line)] bg-[var(--raised)]/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2 text-xs">
        <span className="min-w-0 flex-1">
          <strong className="font-semibold">Demo.</strong>{' '}
          <span className="muted">
            Invented data, no server — everything you do here lives in this tab
            only, and a refresh puts it all back. PIN <strong className="num text-[var(--ink)]">{demoPin}</strong>.
          </span>
        </span>
        <button type="button" onClick={() => window.location.reload()}
          className="btn btn-plain btn-sm shrink-0" aria-label="start again">
          <RotateCcw size={14} /> Reset
        </button>
        <button type="button" onClick={() => setShown(false)}
          className="shrink-0 muted" aria-label="dismiss demo notice">
          <X size={16} />
        </button>
      </div>
    </div>
  )
}
