import { countNoun, dayNumber, daysIn, formatCount, longDate, shortDate, type Range } from '../../lib/sales'
import { timelineDays, type TimelineMark } from '../../lib/salesClients'
import { niceAxis, useWidth } from './chartKit'

/**
 * One client's orders across the range: a vertical mark per order, standing
 * where it was placed, as tall as its boxes. Orders placed on the same day are
 * stacked with a hairline between them, so each one stays visible and the stack
 * is as tall as that day's boxes; drawn on top of each other the smaller ones
 * would disappear. Orders are events, so nothing joins the days.
 */
export function OrderTimeline({ marks, range }: { marks: TimelineMark[]; range: Range }) {
  const { ref, width } = useWidth(320)
  const height = 132
  const pad = { left: 6, right: 6, top: 30, bottom: 32 }
  const days = timelineDays(marks)
  const scale = niceAxis(Math.max(1, ...days.map((d) => d.boxes)), 2)
  const span = Math.max(1, daysIn(range) - 1)
  const x = (date: string) => pad.left + ((dayNumber(date) - dayNumber(range.from)) / span) * (width - pad.left - pad.right)
  const y = (v: number) => height - pad.bottom - (v / scale.top) * (height - pad.top - pad.bottom)
  const busiest = days.reduce<(typeof days)[number] | null>((best, d) => (best === null || d.boxes > best.boxes ? d : best), null)
  const stacked = days.some((d) => d.orders.length > 1)
  const alt = `Timeline of ${countNoun(marks.length, 'order')} from ${longDate(range.from)} to ${longDate(range.to)}.`
    + (busiest ? ` Most in a day: ${countNoun(busiest.boxes, 'box', 'boxes')}${busiest.orders.length > 1 ? ` in ${countNoun(busiest.orders.length, 'order')}` : ''} on ${longDate(busiest.placed_on)}.` : '')

  return (
    <div ref={ref}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt} className="block max-w-full" style={{ fontFamily: 'inherit' }}>
        <text x={0} y={11} fontSize={11} fill="var(--muted)">{stacked ? 'Boxes on each order, same-day orders stacked' : 'Boxes on each order'}</text>
        <line x1={0} x2={width} y1={y(scale.top)} y2={y(scale.top)} stroke="var(--line)" />
        <text x={width} y={y(scale.top) - 4} fontSize={11} textAnchor="end" fill="var(--muted)">{formatCount(scale.top)}</text>
        <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
        {days.map((d) => {
          let below = 0
          return (
            <g key={d.placed_on}>
              {d.orders.map((m, i) => {
                // an order of empties alone still happened: a stub on the line. A hairline parts an order from the one under it.
                const from = y(below) - (i > 0 ? 1 : 0)
                below += m.boxes
                const to = Math.min(from - (i > 0 ? 2 : 3), y(below))
                return <line key={m.id} data-order={m.id} x1={x(d.placed_on)} x2={x(d.placed_on)} y1={from} y2={to}
                  stroke={d === busiest ? 'var(--accent-ink)' : 'var(--sales-mark)'} strokeWidth={3} />
              })}
              <rect x={x(d.placed_on) - 6} y={pad.top - 4} width={12} height={height - pad.top - pad.bottom + 6} fill="transparent">
                <title>{`${longDate(d.placed_on)}: ${countNoun(d.boxes, 'box', 'boxes')}`
                  + (d.orders.length > 1 ? ` in ${countNoun(d.orders.length, 'order')} (${d.orders.map((m) => formatCount(m.boxes)).join(', ')})` : '')}</title>
              </rect>
            </g>
          )
        })}
        {busiest && busiest.boxes > 0 && (
          <text x={Math.max(14, Math.min(width - 14, x(busiest.placed_on)))} y={y(busiest.boxes) - 4} fontSize={11.5} fontWeight={600}
            textAnchor="middle" fill="var(--ink)" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">{formatCount(busiest.boxes)}</text>
        )}
        <text x={0} y={height - 16} fontSize={11} fill="var(--muted)">{shortDate(range.from)}</text>
        <text x={width} y={height - 16} fontSize={11} textAnchor="end" fill="var(--muted)">{shortDate(range.to)}</text>
        <text x={0} y={height - 3} fontSize={11} fill="var(--muted)">Date placed</text>
      </svg>
    </div>
  )
}
