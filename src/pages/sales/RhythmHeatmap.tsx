import { useState, type KeyboardEvent } from 'react'
import { countNoun, formatCount, formatPct } from '../../lib/sales'
import { heatClass, heatKey, shareClass, type HeatRow } from '../../lib/salesClients'
import { clip, toggle, useWidth, wrap, type Selection } from './chartKit'

export type HeatColumn = { key: string; /** Full name, for the readout. */ label: string; /** Short form, for the axis. */ tick: string }

const STEP = ['', 'var(--sales-heat-1)', 'var(--sales-heat-2)', 'var(--sales-heat-3)', 'var(--sales-heat-4)']

/**
 * Clients down the side, days, 7-day blocks or months (or products) across the top, and one cell per
 * pair. A cell's depth of colour is how much: four steps of a single hue, pale
 * for little and deep for much. A pair with no boxes in it is an open slot with a
 * dot, never a grey square, so "nothing" cannot be read as a value. The readout
 * underneath names the cell in words, by click or by arrow keys.
 */
export function RhythmHeatmap({ rows, columns, breaks, asShare, xTitle, keyTitle, slotWord, selected, onSelect }: {
  rows: HeatRow[]
  columns: HeatColumn[]
  breaks: number[]
  /** Cells are shares of the row's own boxes (0 to 1), not boxes. */
  asShare: boolean
  xTitle: string
  /** What the shading measures, for the key: "Boxes in 7 days". */
  keyTitle: string
  /** What one column is: "7 days", "month", "day". */
  slotWord: string
} & Selection) {
  const { ref, width } = useWidth()
  const [cell, setCell] = useState<{ r: number; c: number } | null>(null)

  const n = columns.length
  const labelW = width < 520 ? 118 : Math.min(210, Math.round(width * 0.3))
  const colW = (width - labelW) / Math.max(n, 1)
  // Product names need a few short lines; when a column is too thin for even that, number them.
  const numbered = asShare && colW < 40
  const headLines = asShare && !numbered ? columns.map((c) => wrap(c.tick, colW - 4, 3)) : null
  const head = 18 + (headLines ? Math.max(...headLines.map((l) => l.length)) * 12 + 4 : 16)
  const rowH = 22
  const height = head + rows.length * rowH + 2
  // Date labels: as many as fit, counted back from the newest so it is always named.
  const every = asShare ? 1 : Math.max(1, Math.ceil(58 / colW))

  const active = cell && cell.r < rows.length && cell.c < n ? cell : null

  const describe = (r: HeatRow, c: number): string => {
    if (asShare) {
      return r.orders[c] > 0
        ? `${formatPct(r.cells[c] * 100)} of their boxes (${formatCount(r.orders[c])} of ${formatCount(r.boxes)})`
        : 'none ordered'
    }
    return r.orders[c] > 0 ? `${countNoun(r.cells[c], 'box', 'boxes')} in ${countNoun(r.orders[c], 'order')}` : 'no order'
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = active ?? { r: 0, c: asShare ? 0 : n - 1 }
    const move = (r: number, c: number) => {
      e.preventDefault()
      setCell(active ? { r: Math.max(0, Math.min(rows.length - 1, r)), c: Math.max(0, Math.min(n - 1, c)) } : from)
    }
    if (e.key === 'ArrowDown') move(from.r + 1, from.c)
    else if (e.key === 'ArrowUp') move(from.r - 1, from.c)
    else if (e.key === 'ArrowLeft') move(from.r, from.c - 1)
    else if (e.key === 'ArrowRight') move(from.r, from.c + 1)
    else if (e.key === 'Home') move(from.r, 0)
    else if (e.key === 'End') move(from.r, n - 1)
    else if ((e.key === 'Enter' || e.key === ' ') && active) { e.preventDefault(); onSelect(toggle(selected, rows[active.r].key)) }
    else if (e.key === 'Escape') setCell(null)
  }

  const key = heatKey(breaks, asShare)
  const alt = asShare
    ? `Heat map: ${rows.length} clients by ${n} products, shaded by each product's share of the client's boxes.`
    : `Heat map: ${rows.length} clients by ${n} periods of one ${slotWord}, shaded by boxes ordered. Open slots are periods with no boxes ordered.`

  return (
    <div>
      <div ref={ref} tabIndex={0} role="group" onKeyDown={onKey} className="rounded-md"
        aria-label={`Ordering rhythm. Arrow keys move between cells, Enter chooses the client.`}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt}
          className="block max-w-full" style={{ fontFamily: 'inherit' }}>
          <text x={0} y={11} fontSize={11} fill="var(--muted)">Client</text>
          <text x={labelW} y={11} fontSize={11} fill="var(--muted)">{xTitle}</text>

          {columns.map((c, i) => {
            const cx = labelW + i * colW + colW / 2
            if (headLines) {
              return headLines[i].map((text, k) => (
                <text key={`${c.key}-${k}`} x={cx} y={head - 6 - (headLines[i].length - 1 - k) * 12} fontSize={11} textAnchor="middle" fill="var(--ink)">{text}</text>
              ))
            }
            if (numbered) return <text key={c.key} x={cx} y={head - 6} fontSize={11} textAnchor="middle" fill="var(--ink)">{i + 1}</text>
            if ((n - 1 - i) % every !== 0) return null
            // the newest label is pinned to the right edge, so it can neither clip nor crowd its neighbour
            return i === n - 1
              ? <text key={c.key} x={width} y={head - 6} fontSize={11} textAnchor="end" fill="var(--muted)">{c.tick}</text>
              : <text key={c.key} x={cx} y={head - 6} fontSize={11} textAnchor="middle" fill="var(--muted)">{c.tick}</text>
          })}

          {rows.map((r, ri) => {
            const y = head + ri * rowH
            const chosen = r.key === selected
            return (
              <g key={r.key}>
                <text x={6} y={y + 15} fontSize={12.5} fontWeight={chosen ? 700 : 400} fill="var(--ink)">{clip(r.name, labelW - 14, 12.5)}</text>
                <rect data-client={r.key} x={0} y={y} width={labelW} height={rowH} fill="transparent" className="cursor-pointer"
                  onClick={() => onSelect(toggle(selected, r.key))}>
                  <title>{r.name}</title>
                </rect>
                {columns.map((c, ci) => {
                  const cls = asShare ? shareClass(r.cells[ci], breaks) : heatClass(r.cells[ci], breaks)
                  const cx = labelW + ci * colW
                  const on = active?.r === ri && active.c === ci
                  return (
                    <g key={c.key}>
                      {cls === 0
                        ? <circle cx={cx + colW / 2} cy={y + rowH / 2} r={1.25} fill="var(--line-strong)" />
                        : <rect x={cx + 1.5} y={y + 2.5} width={Math.max(2, colW - 3)} height={rowH - 5} rx={2}
                            fill={STEP[cls]} stroke="var(--sales-heat-3)" strokeWidth={1} />}
                      {on && <rect x={cx + 0.5} y={y + 1.5} width={Math.max(3, colW - 1)} height={rowH - 3} rx={2.5} fill="none" stroke="var(--ink)" strokeWidth={2} />}
                      <rect data-cell={`${r.key}|${c.key}`} x={cx} y={y} width={colW} height={rowH} fill="transparent" className="cursor-pointer"
                        onClick={() => { setCell({ r: ri, c: ci }); if (selected !== r.key) onSelect(r.key) }}>
                        <title>{`${r.name}, ${c.label}: ${describe(r, ci)}`}</title>
                      </rect>
                    </g>
                  )
                })}
                {chosen && <rect x={0.75} y={y + 0.75} width={width - 1.5} height={rowH - 1.5} rx={4} fill="none" stroke="var(--ink)" strokeWidth={1.5} pointerEvents="none" />}
              </g>
            )
          })}
        </svg>
      </div>

      {numbered && (
        <ol className="mt-2 grid list-inside list-decimal grid-cols-2 gap-x-4 text-xs muted sm:grid-cols-3">
          {columns.map((c) => <li key={c.key} className="truncate">{c.label}</li>)}
        </ol>
      )}

      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] muted" aria-label="Key">
        <span>{keyTitle}:</span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="1.5" fill="var(--line-strong)" /></svg>none
        </span>
        {key.map((text, i) => (
          <span key={text} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="sales-key" style={{ background: STEP[i + 1] }} />{text}
          </span>
        ))}
      </p>

      <p className="mt-1 min-h-[1.25rem] text-sm" aria-live="polite" aria-label="selected cell">
        {active && (
          <>
            <span className="font-medium">{rows[active.r].name}, {columns[active.c].label}:</span>{' '}
            {describe(rows[active.r], active.c)}
          </>
        )}
      </p>

      {/* a table is as wide as its cells whatever its own width says, so the wrapper does the hiding */}
      <div className="sr-only"><table>
        <caption>{asShare ? 'Share of each client’s boxes by product, percent' : `Boxes ordered by client per ${slotWord}`}</caption>
        <thead><tr><th>Client</th>{columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><th scope="row">{r.name}</th>{r.cells.map((v, i) => <td key={columns[i].key}>{asShare ? Math.round(v * 100) : v}</td>)}</tr>
          ))}
        </tbody>
      </table></div>
    </div>
  )
}
