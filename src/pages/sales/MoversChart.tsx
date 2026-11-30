import { formatCount, type Movers } from '../../lib/sales'

/**
 * Change in boxes by product as bars either side of a zero line: rises to the
 * right, falls to the left, biggest rise first and biggest fall last. The sign
 * and the side carry the direction; colour only repeats it.
 */
export function MoversChart({ movers, colourOf }: { movers: Movers; colourOf: (id: string | null) => string | null }) {
  const rows = [...movers.rises, ...[...movers.falls].reverse()]
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.boxes - r.prev)))
  return (
    <ul aria-label="Biggest changes in boxes by product" className="space-y-2.5">
      {rows.map((r) => {
        const diff = r.boxes - r.prev
        const up = diff > 0
        return (
          <li key={r.key} className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.25rem] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.75rem] items-center gap-x-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="swatch !min-h-[1.75rem]" aria-hidden="true"
                style={colourOf(r.product_id) ? { background: colourOf(r.product_id)! } : undefined} />
              <span className="min-w-0">
                <span className="block truncate">{r.name}</span>
                <span className="block truncate text-xs muted">{formatCount(r.prev)} then, {formatCount(r.boxes)} now</span>
              </span>
            </span>
            {/* the zero line is the one piece of structure this chart needs */}
            <span className="relative block h-6" aria-hidden="true">
              <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--line-strong)]" />
              <span className="sales-bar absolute top-1/2 -mt-[5px] !h-[10px]" data-dir={up ? 'up' : 'down'}
                style={{ width: `${(Math.abs(diff) / max) * 50}%`, ...(up ? { left: '50%' } : { right: '50%' }) }} />
            </span>
            <span className={`text-right font-medium tabular-nums ${up ? 'sales-up' : 'sales-down'}`}>
              {up ? '+' : '−'}{formatCount(Math.abs(diff))}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
