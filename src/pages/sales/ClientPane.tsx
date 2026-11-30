import { forwardRef, type ReactNode } from 'react'
import { MousePointerClick, X } from 'lucide-react'
import { change, countNoun, formatCount, longDate, shareWords, wholeShares, type Range } from '../../lib/sales'
import { BASKET_ROWS, sizeMixWords, type ClientDetail, type Rhythm } from '../../lib/salesClients'
import { BarList, type BarRow } from './BarList'
import { Delta } from './Delta'
import { OrderTimeline } from './OrderTimeline'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--line)] py-1.5">
      <dt className="muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  )
}

/**
 * Details on demand: everything about the one client that was chosen in any of
 * the views. With nobody chosen it says how to choose, so the space never reads
 * as a chart that failed to load.
 */
export const ClientPane = forwardRef<HTMLElement, {
  name: string | null
  detail: ClientDetail | null
  rhythm: Rhythm | null
  range: Range
  comparable: boolean
  /** "the 3 months before" */
  beforeWords: string
  /** ", 5L only" when a product or size filter is on. */
  scope: string
  colourOf: (id: string | null) => string | null
  onClear: () => void
}>(function ClientPane({ name, detail, rhythm, range, comparable, beforeWords, scope, colourOf, onClear }, ref) {
  if (name === null || detail === null) {
    return (
      <section ref={ref} id="sales-client" tabIndex={-1} aria-label="Client detail" className="card sales-pane sales-anchor p-4">
        <h3 className="sales-title">No client chosen</h3>
        <p className="mt-2 flex items-start gap-2 text-sm muted">
          <MousePointerClick size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>Choose a client in any chart or table to see what they order, when, and how that has changed.</span>
        </p>
      </section>
    )
  }

  const top = detail.basket.slice(0, BASKET_ROWS)
  const rest = detail.basket.slice(BASKET_ROWS)
  const bars: BarRow[] = [
    ...top.map((p) => ({ key: p.key, name: p.name, value: p.boxes, colour: colourOf(p.product_id) })),
    ...(rest.length > 0 ? [{ key: 'rest', name: `${countNoun(rest.length, 'other product')}`, value: rest.reduce((n, p) => n + p.boxes, 0), quiet: true }] : []),
  ]

  return (
    <section ref={ref} id="sales-client" tabIndex={-1} aria-label="Client detail" className="card sales-pane sales-anchor p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="sales-title break-words">{name}{scope}</h3>
          <p className="mt-0.5 text-[0.8125rem] muted">
            {detail.orders === 0
              ? 'No orders in this range.'
              : `${countNoun(detail.orders, 'order')} and ${countNoun(detail.boxes, 'box', 'boxes')} in this range.`}
          </p>
        </div>
        <button type="button" className="btn btn-plain btn-sm shrink-0" onClick={onClear}>
          <X size={14} aria-hidden="true" /> Clear
        </button>
      </div>

      <dl className="mt-3 text-sm">
        <Fact label="Orders">
          {formatCount(detail.orders)}
          {comparable && <span className="block text-xs font-normal"><Delta change={change(detail.orders, detail.prevOrders)} was={formatCount(detail.prevOrders)} /></span>}
        </Fact>
        <Fact label="Boxes">
          {formatCount(detail.boxes)}
          {comparable && <span className="block text-xs font-normal"><Delta change={change(detail.boxes, detail.prevBoxes)} was={formatCount(detail.prevBoxes)} /></span>}
        </Fact>
        {rhythm && (
          <>
            <Fact label="First order on record">{longDate(rhythm.first)}</Fact>
            <Fact label="Usual gap between orders">
              {rhythm.usualGap === null ? <span className="font-normal muted">Too few orders to say</span> : `${formatCount(rhythm.usualGap)} days`}
            </Fact>
            <Fact label="Last order">
              {rhythm.daysSince === 0 ? 'Today' : `${countNoun(rhythm.daysSince, 'day')} ago`}
              <span className="block text-xs font-normal muted">{longDate(rhythm.last)}</span>
            </Fact>
          </>
        )}
      </dl>
      {rhythm && <p className="mt-1.5 text-xs muted">First order, usual gap and last order come from every order on record, not only this range.</p>}

      {detail.orders > 0 && (
        <>
          <h4 className="mt-5 text-sm font-semibold">
            {top[0] ? `${top[0].name} is ${shareWords(wholeShares(bars.map((b) => b.value), detail.boxes)[0], top[0].boxes)} of their boxes` : 'No boxes on these orders'}
          </h4>
          <p className="mb-1.5 text-xs muted">Boxes by product, largest first.{detail.sizes.length > 0 && ` Sizes: ${sizeMixWords(detail)}.`}</p>
          {bars.length > 0 && <BarList label="This client’s boxes by product" rows={bars} total={detail.boxes} lead={bars[0]?.key} swatches />}

          <h4 className="mt-5 text-sm font-semibold">{countNoun(detail.timeline.length, 'order')} in this range</h4>
          <div className="mt-1.5"><OrderTimeline marks={detail.timeline} range={range} /></div>
        </>
      )}

      {comparable && (detail.dropped.length > 0 || detail.added.length > 0) && (
        <div className="mt-5 space-y-3 text-sm">
          {detail.dropped.length > 0 && (
            <div>
              <h4 className="font-semibold">Ordered in {beforeWords}, not in this range</h4>
              <p className="mt-0.5 muted">{detail.dropped.join(', ')}</p>
            </div>
          )}
          {detail.added.length > 0 && (
            <div>
              <h4 className="font-semibold">Ordered in this range, not in {beforeWords}</h4>
              <p className="mt-0.5 muted">{detail.added.join(', ')}</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
})
