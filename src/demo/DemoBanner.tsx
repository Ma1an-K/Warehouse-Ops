import { useEffect, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { demoPin } from './client'

/**
 * The strip at the foot of the screen saying what this is, and — the reason it
 * exists at all — what PIN to type.
 *
 * The PIN gets its own bordered chip rather than sitting in the sentence.
 * Somebody landing on the sign-in screen needs one thing from this bar, and
 * they should not have to read a paragraph to find it.
 *
 * It sits at the bottom because the app's own header is sticky and a second bar
 * above it would eat the small screen this is designed for. Dismissible, since
 * after the first minute it has said its piece.
 */
export function DemoBanner({ pad = false }: {
  /**
   * Reserve room at the foot of the page so the bar cannot cover the last row.
   * Off on the sign-in screen, which is exactly one viewport tall and would
   * otherwise gain a pointless 88px of scroll.
   */
  pad?: boolean
}) {
  const [shown, setShown] = useState(true)

  useEffect(() => {
    if (!pad) return
    document.body.style.paddingBottom = shown ? '5.5rem' : ''
    return () => { document.body.style.paddingBottom = '' }
  }, [shown, pad])

  if (!shown) return null

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] border-t border-[var(--line)]
                    bg-[var(--raised)]/95 shadow-[0_-6px_20px_var(--shadow)] backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
        <span className="flex shrink-0 items-center gap-2.5 rounded-xl border-2 border-[var(--accent)]
                         bg-[var(--accent-soft)] px-3 py-1.5">
          <span className="text-[0.6rem] font-bold uppercase leading-none tracking-widest text-[var(--accent-ink)]">
            PIN
          </span>
          <span className="num text-2xl font-bold leading-none tracking-[0.15em] text-[var(--accent-ink)]">
            {demoPin}
          </span>
        </span>

        <span className="min-w-0 flex-1 text-xs leading-snug">
          <strong className="font-semibold">Demo.</strong>{' '}
          <span className="muted">Invented data. Anything you change resets on refresh.</span>
        </span>

        <button type="button" onClick={() => window.location.reload()}
          className="btn btn-plain btn-sm shrink-0" aria-label="start again">
          <RotateCcw size={14} /> Reset
        </button>
        <button type="button" onClick={() => setShown(false)}
          className="shrink-0 muted" aria-label="dismiss demo notice">
          <X size={18} />
        </button>
      </div>
    </div>
  )
}
