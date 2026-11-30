import { useState, type KeyboardEvent } from 'react'
import { formatCount } from '../../lib/sales'
import type { ClientTotal } from '../../lib/salesClients'
import { clip, niceAxis, ticksOf, toggle, useWidth, type Selection } from './chartKit'

const signed = (n: number) => `${n > 0 ? '+' : '−'}${formatCount(Math.abs(n))}`

/**
 * Two dots per client on one scale from zero: hollow for the period before,
 * filled for this one, joined by a line whose arrowhead points the way the
 * client moved. Position carries the two values and the line's length the
 * change; colour and the signed figure at the end of the row only repeat the
 * direction. One Tab stop: arrow keys walk the rows, Enter chooses a client.
 */
export function ChangeDumbbell({ rows, beforeWords, selected, onSelect }: {
  rows: ClientTotal[]
  /** How the earlier period is named, e.g. "the 3 months before". */
  beforeWords: string
} & Selection) {
  const { ref, width } = useWidth()
  const [active, setActive] = useState<number | null>(null)

  // On a phone the name gets a line of its own above the marks.
  const stacked = width < 560
  const labelW = stacked ? 0 : Math.min(230, Math.round(width * 0.32))
  const valueW = 58
  const x0 = stacked ? 10 : labelW + 14
  const x1 = stacked ? width - 10 : width - valueW - 12
  const head = 38
  const rowH = stacked ? 42 : 28
  const height = head + rows.length * rowH + 6
  const scale = niceAxis(Math.max(1, ...rows.flatMap((r) => [r.boxes, r.prevBoxes])), stacked ? 2 : 4)
  const x = (v: number) => x0 + (v / scale.top) * (x1 - x0)

  const at = active !== null && active < rows.length ? active : null
  const shown = at !== null ? rows[at] : rows.find((r) => r.key === selected) ?? null

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = (to: number) => { e.preventDefault(); setActive(Math.max(0, Math.min(rows.length - 1, to))) }
    if (e.key === 'ArrowDown') move(at === null ? 0 : at + 1)
    else if (e.key === 'ArrowUp') move(at === null ? rows.length - 1 : at - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(rows.length - 1)
    else if ((e.key === 'Enter' || e.key === ' ') && at !== null) { e.preventDefault(); onSelect(toggle(selected, rows[at].key)) }
    else if (e.key === 'Escape') setActive(null)
  }

  const alt = `Connected dot plot of boxes ordered by client, ${beforeWords} against this period, for the ${rows.length} largest changes. `
    + rows.slice(0, 3).map((r) => `${r.name} ${signed(r.boxes - r.prevBoxes)}`).join(', ') + '.'

  return (
    <div>
      <div ref={ref} tabIndex={0} role="group" onKeyDown={onKey} onBlur={() => setActive(null)} className="rounded-md"
        aria-label="Clients whose boxes changed most. Up and down arrow keys move between clients, Enter chooses one.">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt}
          className="block max-w-full" style={{ fontFamily: 'inherit' }}>
          {/* structure: a titled scale from zero, light enough to sit behind the marks */}
          {!stacked && <text x={0} y={11} fontSize={11} fill="var(--muted)">Client</text>}
          <text x={x0} y={11} fontSize={11} fill="var(--muted)">Boxes ordered</text>
          <text x={width} y={11} fontSize={11} fill="var(--muted)" textAnchor="end">Change</text>
          {ticksOf(scale).map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={head - 6} y2={height - 4} stroke={t === 0 ? 'var(--line-strong)' : 'var(--line)'} />
              <text x={x(t)} y={27} fontSize={11} fill="var(--muted)" textAnchor={t === 0 ? 'start' : stacked && t === scale.top ? 'end' : 'middle'}>{formatCount(t)}</text>
            </g>
          ))}

          {rows.map((r, i) => {
            const top = head + i * rowH
            const cy = stacked ? top + 30 : top + rowH / 2
            const diff = r.boxes - r.prevBoxes
            const up = diff > 0
            const colour = up ? 'var(--accent-ink)' : 'var(--warn)'
            const a = x(r.prevBoxes), b = x(r.boxes)
            const chosen = r.key === selected
            const dir = up ? 1 : -1
            // the arrowhead sits just short of the filled dot, and only where the line has room for it
            const tip = b - dir * 7
            return (
              <g key={r.key}>
                {at === i && <rect x={0} y={top + 1} width={width} height={rowH - 2} rx={4} fill="var(--raised)" />}
                {chosen && <rect x={0.75} y={top + 1.75} width={width - 1.5} height={rowH - 3.5} rx={4} fill="none" stroke="var(--ink)" strokeWidth={1.5} />}
                <text x={stacked ? 6 : 6} y={stacked ? top + 16 : cy + 4} fontSize={12.5} fontWeight={chosen ? 700 : 400} fill="var(--ink)"
                  stroke={at === i ? 'var(--raised)' : 'var(--surface)'} strokeWidth={stacked ? 4 : 0} paintOrder="stroke">
                  {clip(r.name, stacked ? width - valueW - 16 : labelW - 6, 12.5)}
                </text>
                <line x1={a} x2={b} y1={cy} y2={cy} stroke={colour} strokeWidth={2} />
                {Math.abs(b - a) >= 22 && (
                  <path d={`M ${tip} ${cy} l ${-dir * 7} -4.5 l 0 9 z`} fill={colour} />
                )}
                <circle cx={a} cy={cy} r={4.5} fill="var(--surface)" stroke={colour} strokeWidth={2} />
                <circle cx={b} cy={cy} r={4.5} fill={colour} />
                <text x={width - 6} y={stacked ? top + 16 : cy + 4} fontSize={12.5} fontWeight={600} textAnchor="end" fill={colour}
                  style={{ fontVariantNumeric: 'tabular-nums' }}>{signed(diff)}</text>
                <rect data-client={r.key} x={0} y={top} width={width} height={rowH} fill="transparent" className="cursor-pointer"
                  onClick={() => { setActive(null); onSelect(toggle(selected, r.key)) }}>
                  <title>{`${r.name}: ${formatCount(r.prevBoxes)} boxes in ${beforeWords}, ${formatCount(r.boxes)} now (${signed(diff)})`}</title>
                </rect>
              </g>
            )
          })}
        </svg>
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] muted">
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="12" aria-hidden="true"><circle cx="7" cy="6" r="4" fill="var(--surface)" stroke="var(--muted)" strokeWidth="2" /></svg>
          {beforeWords}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="12" aria-hidden="true"><circle cx="7" cy="6" r="5" fill="var(--muted)" /></svg>
          this period
        </span>
        <span><span className="sales-up font-semibold">+</span> more boxes, <span className="sales-down font-semibold">−</span> fewer</span>
      </p>

      <p className="mt-1 min-h-[1.25rem] text-sm" aria-live="polite" aria-label="selected change">
        {shown && (
          <>
            <span className="font-medium">{shown.name}:</span>{' '}
            {formatCount(shown.prevBoxes)} boxes in {beforeWords}, {formatCount(shown.boxes)} now ({signed(shown.boxes - shown.prevBoxes)})
          </>
        )}
      </p>

      {/* a table is as wide as its cells whatever its own width says, so the wrapper does the hiding */}
      <div className="sr-only"><table>
        <caption>Boxes ordered by client, {beforeWords} and this period</caption>
        <thead><tr><th>Client</th><th>Before</th><th>Now</th><th>Change</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{r.name}</td><td>{r.prevBoxes}</td><td>{r.boxes}</td><td>{r.boxes - r.prevBoxes}</td></tr>)}
        </tbody>
      </table></div>
    </div>
  )
}
