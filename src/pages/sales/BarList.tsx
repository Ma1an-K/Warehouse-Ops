import { barShare, formatCount, shareWords, wholeShares } from '../../lib/sales'

export type BarRow = { key: string; name: string; value: number; colour?: string | null; quiet?: boolean }

/**
 * Parts of one whole. Each row prints its value and its share of `total`, and
 * its bar covers exactly that share of a faint full-width track, so a bar's
 * length and the percentage beside it always say the same thing: 19% of the
 * boxes is 19% of the track. Every row is on the same 0–100% scale. The name
 * and figure sit on one line and the bar under them, which holds up at any
 * width. `lead` paints one row as the highlight.
 */
export function BarList({ rows, total, lead, selected, onSelect, label, swatches = false, twoUp = false }: {
  rows: BarRow[]
  /** What the shares are a share of. */
  total: number
  lead?: string
  selected?: string | null
  /** When given, each row is a button that narrows the page to it. */
  onSelect?: (key: string) => void
  label: string
  swatches?: boolean
  /** Run the list down two columns on a wide screen. Both columns keep one scale. */
  twoUp?: boolean
}) {
  // Whole percentages that add up: printed 17 + 15 + … can otherwise come to 102.
  const shares = wholeShares(rows.map((r) => r.value), total)
  return (
    <ul aria-label={label} className={twoUp ? 'space-y-0.5 sm:columns-2 sm:gap-x-10' : 'space-y-0.5'}>
      {rows.map((r, i) => {
        const body = (
          <>
            <span className="flex items-baseline gap-2 text-sm">
              {swatches && <span className="swatch !min-h-[0.875rem] self-center" aria-hidden="true"
                style={r.colour ? { background: r.colour } : undefined} />}
              <span className={`min-w-0 flex-1 truncate ${r.quiet ? 'muted' : ''}`}>{r.name}</span>
              <span className="font-medium tabular-nums">{formatCount(r.value)}</span>
              <span className="w-9 text-right text-xs muted tabular-nums">{total > 0 ? shareWords(shares[i], r.value) : '–'}</span>
            </span>
            {/* A remainder row ("20 other products") gets the bar its share earns, like any other row. */}
            {total > 0 && (
              <span className="sales-track mt-1" aria-hidden="true">
                {r.value > 0 && <span className="sales-bar" data-lead={r.key === lead} style={{ width: `${barShare(r.value, total)}%` }} />}
              </span>
            )}
          </>
        )
        return (
          <li key={r.key} className="break-inside-avoid">
            {onSelect && !r.quiet
              ? <button type="button" className="sales-row" aria-pressed={selected === r.key}
                  aria-label={`${r.name}: ${formatCount(r.value)} boxes, ${shareWords(shares[i], r.value)} of the total. ${selected === r.key ? 'Showing only this' : 'Show only this'}`}
                  onClick={() => onSelect(r.key)}>{body}</button>
              : <div className="sales-row">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}
