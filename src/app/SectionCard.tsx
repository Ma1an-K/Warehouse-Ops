import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react'

export type Tone = 'accent' | 'warn' | 'neutral'

/**
 * The section card the old app was built from: a coloured edge naming the kind
 * of work, an icon chip, a title with a line saying what it is, and a count you
 * can read without opening it.
 *
 * The colour is the *state of the work* — green is ready, amber is waiting —
 * which is the same vocabulary the order badges and allocated/needed figures
 * already use. Product colours stay where they belong, on the products.
 */
export function SectionCard({
  title, ariaLabel, description, icon: Icon, tone = 'neutral', count, to, defaultOpen = true, children,
}: {
  title: string
  /**
   * The name assistive tech and tests address the card by, when the visible title
   * carries more than that — a raw invoice shows "INV-8803 · Base Concentrate A" but is
   * still the invoice INV-8803. Defaults to the title.
   */
  ariaLabel?: string
  description?: string
  icon: LucideIcon
  tone?: Tone
  /** Shown as a badge, and readable with the card closed. */
  count?: ReactNode
  /** Renders the header as a link rather than a toggle. */
  to?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section aria-label={ariaLabel ?? title} className={`card overflow-hidden section-${tone}`}>
      <button type="button" aria-expanded={open} aria-label={`${open ? 'collapse' : 'expand'} ${ariaLabel ?? title}`}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 p-3 text-left">
        <span className="chip" aria-hidden="true"><Icon /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{title}</span>
          {description && <span className="block truncate text-xs muted">{description}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {count !== undefined && <span className="badge badge-count">{count}</span>}
          <span className="muted">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
        </span>
      </button>

      {open && (
        <div className="border-t border-[var(--line)] p-3">
          {children}
          {to && <div className="mt-2 text-right text-sm">{to}</div>}
        </div>
      )}
    </section>
  )
}

/** An empty state that says what it means, rather than leaving a blank panel. */
export function Empty({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-7 text-center">
      <span className="chip chip-lg mb-2" aria-hidden="true"><Icon /></span>
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="text-xs muted">{hint}</p>}
    </div>
  )
}
