import type { ReactNode } from 'react'

/**
 * A titled card. A short plain name says what the table or chart is, the title
 * under it states the finding; `about` says how to read it and `count` how much
 * of the data it is showing.
 */
export function Panel({ title, about, aside, children, label, name, count }: {
  title: string; about: string; aside?: ReactNode; children: ReactNode; label: string
  /** The name shown above the finding. Defaults to the label assistive tech already reads. */
  name?: string
  /** "15 of 158 clients shown" — so a filtered view is never mistaken for the whole. */
  count?: string
}) {
  return (
    <section aria-label={label} className="card min-w-0 p-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          {/* The section's aria-label already says this, so it is not read twice. */}
          <p className="sales-name" aria-hidden="true">{name ?? label}</p>
          <h3 className="sales-title">{title}</h3>
          <p className="mt-0.5 text-[0.8125rem] muted">{about}</p>
        </div>
        {aside}
      </div>
      {children}
      {count && <p className="mt-3 border-t border-[var(--line)] pt-2 text-xs muted">{count}</p>}
    </section>
  )
}

/** Said in place of a chart that has nothing to draw, so an empty view is never a blank box. */
export function Nothing({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-[var(--line-strong)] px-3 py-4 text-sm muted">{children}</p>
}
