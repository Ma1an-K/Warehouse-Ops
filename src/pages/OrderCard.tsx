import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Order, OrderLine } from '../lib/orders'
import { useProductColours } from '../lib/productColours'
import { qtyClass } from '../lib/allocation'

/**
 * An Order as a card, shared by the Orders page and the Freight page so the two
 * look alike. The card owns what every Order shows (customer, invoice, one
 * badge, allocation progress, and its Lines when opened); each page passes in
 * what it does with the Order: its badge, the buttons along the bottom, any
 * notices under the header, a panel under the buttons, and extra controls on a
 * Line.
 */
export function OrderCard({ order, badge, actions, notices, panel, lineExtra, focused = false, warn = false }: {
  order: Order
  /** The one badge in the header, which answers the only question worth asking of an Order on this page. */
  badge: ReactNode
  /** The buttons along the bottom. */
  actions: ReactNode
  /** Shown under the header, outside its button, whose label would hide them from a screen reader. */
  notices?: ReactNode
  /** Shown under the buttons, such as the freight quote. */
  panel?: ReactNode
  /** Extra controls at the end of a Line, when it is open. */
  lineExtra?: (l: OrderLine) => ReactNode
  /** Arrived here from a link to this Order: open it and bring it into view. */
  focused?: boolean
  /** Needs attention (a missed pickup, say): the card's border turns amber. */
  warn?: boolean
}) {
  const [open, setOpen] = useState(focused)
  const card = useRef<HTMLDivElement>(null)
  const colourOf = useProductColours()

  // Orders are listed oldest first, so the one followed from a link is usually
  // below the fold; opening it where nobody can see it looks like the link did
  // nothing. scrollIntoView is optional-called because jsdom has no layout and
  // does not implement it.
  useEffect(() => {
    if (focused) card.current?.scrollIntoView?.({ block: 'start' })
  }, [focused])
  // Progress is counted in product lines fully allocated, not boxes — a worker
  // cares which products are still outstanding. Boxes are shown as a separate total.
  const productsDone = order.lines.filter((l) => l.qty_allocated >= l.qty_needed).length
  // Empty lines are bottles, not boxes, so they are not part of the box total.
  const boxes = order.lines.reduce((s, l) => s + (l.is_empty ? 0 : l.qty_needed), 0)
  const short = order.lines.length - productsDone
  const pct = order.lines.length === 0 ? 0 : Math.round((productsDone / order.lines.length) * 100)

  // The card's scroll margin keeps it clear of the app bar and the sticky page
  // header when scrolled into view — they would otherwise cover the customer's
  // name, the one part of the card you followed the link to see.
  return (
    <div ref={card} data-warn={warn || undefined} className="card mb-3 scroll-mt-[calc(var(--app-header-h)+5rem)]">
      <button type="button" aria-label={`expand ${order.customer_name}`} onClick={() => setOpen((o) => !o)}
        className="w-full p-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{order.customer_name}</p>
            {order.invoice_number && <p className="num text-xs muted">#{order.invoice_number}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {badge}
            <span aria-hidden="true" className="muted">{open ? '▾' : '▸'}</span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-3">
          <span className="progress flex-1" data-short={short > 0} aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="shrink-0 text-xs muted">
            <span className="num">{productsDone} of {order.lines.length}</span> products allocated
            {' · '}<span className="num">{boxes}</span> boxes
          </span>
        </div>
      </button>

      {notices}

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-3 py-2">
        {actions}
      </div>

      {panel}

      {open && (
        <div className="border-t border-[var(--line)] px-3 py-2">
          {order.notes && <p className="note mb-2">{order.notes}</p>}
          <ul className="divide-y divide-[var(--line)] text-sm">
            {order.lines.map((l) => (
              <li key={l.product_id + l.size_code + String(l.is_empty)}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="swatch" aria-hidden="true"
                  style={colourOf(l.product_id) ? { background: colourOf(l.product_id)! } : undefined} />
                <span className="min-w-0 flex-1 truncate">
                  {l.product_name}{l.is_empty ? ' Empty' : ''} <span className="muted">· {l.size_code}</span>
                </span>
                <span className={`num font-semibold ${qtyClass(l.qty_allocated, l.qty_needed, l.is_empty)}`}>
                  {l.is_empty ? `${l.qty_needed} units` : `${l.qty_allocated}/${l.qty_needed}`}
                </span>
                {lineExtra?.(l)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** "<n> short" or "Ready to wrap" on an in-progress Order. */
export function ProgressBadge({ order }: { order: Order }) {
  const short = order.lines.filter((l) => l.qty_allocated < l.qty_needed).length
  return short === 0
    ? <span className="badge badge-ok">Ready to wrap</span>
    : <span className="badge badge-warn">{short} short</span>
}

export function WrappedBadge({ order }: { order: Order }) {
  return <span className="badge badge-neutral">Wrapped · {order.weight_kg} kg</span>
}

export function BookedBadge({ order }: { order: Order }) {
  return <span className="badge badge-ok">Booked · {order.weight_kg} kg</span>
}

/** A button on a card, which must not also open or close the card. */
export function CardButton({ onClick, className, children, ...rest }: {
  onClick: () => void; className: string; children: ReactNode; 'aria-expanded'?: boolean; disabled?: boolean; title?: string
}) {
  return (
    <button type="button" {...rest} className={`btn btn-sm ${className}`}
      onClick={(e) => { e.stopPropagation(); onClick() }}>
      {children}
    </button>
  )
}
