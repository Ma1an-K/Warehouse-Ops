import { useId, useState, type KeyboardEvent } from 'react'
import { countNoun, formatCount, type Bucket, type Grain, type Point } from '../../lib/sales'
import { niceAxis, slotLabel, useWidth } from './chartKit'

const slotWords: Record<Grain, string> = { day: 'Matching day', week: 'Matching 7 days', month: 'Matching month' }

/** " (Thu 24 Sept)" — the dates a previous-period figure is for, so "matching" never has to be taken on trust. */
const matchLabel = (b: Bucket | null | undefined): string => (b ? ` (${b.label})` : '')

/**
 * Orders or boxes per bucket as bars from zero. The newest bucket is the one
 * highlight; a dark tick across a slot marks the matching bucket of the period before.
 * The readout under the chart follows the pointer or the arrow keys, so every
 * value is reachable without a mouse.
 */
export function TrendChart({ buckets, points, previous, previousBuckets = null, metric, grain, previousWords }: {
  buckets: Bucket[]
  points: Point[]
  /** The matching buckets of the previous period, or null when they do not line up. A slot with no match is null. */
  previous: (Point | null)[] | null
  /** Which bucket each of those figures is for, so the readout can name its dates. */
  previousBuckets?: (Bucket | null)[] | null
  metric: keyof Point
  grain: Grain
  /** How the previous period is named in the readout, e.g. "the 3 months before". */
  previousWords: string
}) {
  const { ref, width } = useWidth()
  const [picked, setPicked] = useState<number | null>(null)
  const hatch = useId()
  const hatchNewest = useId()

  const n = buckets.length
  const last = n - 1
  const active = picked !== null && picked < n ? picked : last
  const noun = metric === 'orders' ? 'orders' : 'boxes'
  const say = (n: number) => (metric === 'orders' ? countNoun(n, 'order') : countNoun(n, 'box', 'boxes'))
  const values = points.map((p) => p[metric])
  const before = previous?.map((p) => (p === null ? null : p[metric])) ?? null

  const height = width < 480 ? 190 : 230
  const pad = { top: 20, bottom: 24 }
  const plotH = height - pad.top - pad.bottom
  const { top, step } = niceAxis(Math.max(1, ...values, ...(before ?? []).map((v) => v ?? 0)))
  const y = (v: number) => pad.top + plotH - (v / top) * plotH
  const slot = width / Math.max(n, 1)
  const barW = Math.max(2, Math.min(slot * 0.7, 46))
  const peak = values.indexOf(Math.max(...values))

  // As many date labels as fit, counted back from the newest so it is always named.
  const every = Math.max(1, Math.ceil(64 / slot))
  const labelled = (i: number) => (last - i) % every === 0

  const refs: number[] = []
  for (let v = step; v <= top; v += step) refs.push(v)

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = (to: number) => { e.preventDefault(); setPicked(Math.max(0, Math.min(last, to))) }
    if (e.key === 'ArrowLeft') move(active - 1)
    else if (e.key === 'ArrowRight') move(active + 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(last)
    else if (e.key === 'Escape') setPicked(null)
  }

  const alt = `Bar chart of ${noun} placed per ${grain === 'week' ? '7 days' : grain}, ${buckets[0]?.label} to ${buckets[last]?.label}. `
    + `Highest: ${formatCount(values[peak] ?? 0)} in ${buckets[peak]?.label}. Latest: ${formatCount(values[last] ?? 0)}.`

  return (
    <div>
      <div ref={ref} tabIndex={0} role="group" onKeyDown={onKey} onMouseLeave={() => setPicked(null)}
        aria-label={`${noun} over time. Left and right arrow keys read each bar.`}
        className="rounded-md">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt}
          className="block max-w-full" style={{ fontFamily: 'inherit' }}>
          <defs>
            <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="var(--surface)" />
              <rect width="2.5" height="5" fill="var(--sales-mark)" />
            </pattern>
            {/* the newest bar stays the one green mark even when it covers only part of a period */}
            <pattern id={hatchNewest} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="var(--surface)" />
              <rect width="2.5" height="5" fill="var(--accent-ink)" />
            </pattern>
          </defs>

          {/* the selected slot */}
          {picked !== null && picked < n && (
            <rect x={picked * slot} y={pad.top - 14} width={slot} height={plotH + 14} fill="var(--raised)" />
          )}

          {/* structure: light, and labelled in place rather than on an axis */}
          {refs.map((v) => (
            <g key={v}>
              <line x1={0} x2={width} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={1} />
              <text x={0} y={y(v) - 4} fontSize={11} fill="var(--muted)">{formatCount(v)}</text>
            </g>
          ))}
          <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" strokeWidth={1} />

          {buckets.map((b, i) => {
            const v = values[i]
            const x = i * slot + (slot - barW) / 2
            const colour = i === last ? 'var(--accent-ink)' : 'var(--sales-mark)'
            const fill = b.partial ? `url(#${i === last ? hatchNewest : hatch})` : colour
            const was = before ? before[i] : null
            const named = i === last || (i === peak && Math.abs(peak - last) * slot > 40)
            // A label stays over its own slot: at a chart edge it is pinned to the slot's edge, not slid over a neighbour.
            const valueAt = slotLabel(i, slot, width, formatCount(v), 12)
            const tickAt = slotLabel(i, slot, width, b.tick, 11)
            return (
              <g key={b.from}>
                {v > 0 && <rect x={x} y={y(v)} width={barW} height={y(0) - y(v)} fill={fill}
                  stroke={b.partial ? colour : undefined} />}
                {was !== null && was > 0 && (
                  <line x1={i * slot + Math.min(3, slot * 0.1)} x2={(i + 1) * slot - Math.min(3, slot * 0.1)}
                    y1={y(was)} y2={y(was)} stroke="var(--ink)" strokeWidth={2} />
                )}
                {named && (
                  <text x={valueAt.x} y={(was !== null && was > v && y(v) - y(was) < 18 ? y(was) : y(v)) - 5}
                    fontSize={12} fontWeight={600} textAnchor={valueAt.anchor} fill="var(--ink)">{formatCount(v)}</text>
                )}
                {labelled(i) && (
                  <text x={tickAt.x} y={height - 7} fontSize={11} textAnchor={tickAt.anchor} fill="var(--muted)">{b.tick}</text>
                )}
                <rect x={i * slot} y={0} width={slot} height={height} fill="transparent"
                  onMouseEnter={() => setPicked(i)} onClick={() => setPicked(i)} />
              </g>
            )
          })}
        </svg>
      </div>

      <p className="mt-2 text-sm" aria-live="polite" aria-label="selected bar">
        <span className="font-medium">{buckets[active]?.label}{buckets[active]?.partial ? ' (part)' : ''}:</span>{' '}
        {say(values[active] ?? 0)}
        {before && (
          <span className="muted">
            {before[active] === null
              ? `. No ${slotWords[grain].toLowerCase()} in ${previousWords}`
              : `. ${slotWords[grain]} in ${previousWords}: ${formatCount(before[active])}${matchLabel(previousBuckets?.[active])}`}
          </span>
        )}
      </p>

      <table className="sr-only">
        <caption>{noun} placed per {grain === 'week' ? '7 days' : grain}</caption>
        <thead><tr><th>Period</th><th>This period</th>{before && <th>Previous period</th>}</tr></thead>
        <tbody>
          {buckets.map((b, i) => (
            <tr key={b.from}><td>{b.label}</td><td>{values[i]}</td>{before && <td>{before[i] ?? 'no match'}</td>}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
