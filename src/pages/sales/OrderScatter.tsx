import { useMemo, useState, type KeyboardEvent } from 'react'
import { countNoun, formatCount, formatRatio } from '../../lib/sales'
import type { PatternPoint } from '../../lib/salesClients'
import { clip, niceAxis, textWidth, ticksOf, toggle, useWidth, type Selection } from './chartKit'

const NAMED = 5
type Box = { x: number; y: number; w: number; h: number }
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * One point per client: how many orders across, how many boxes per order up.
 * Both scales start at zero. Only the largest few clients are named on the
 * plot; any other is named in the readout when it is clicked or reached with
 * the arrow keys, which walk the clients from the largest down.
 */
export function OrderScatter({ points, selected, onSelect }: { points: PatternPoint[] } & Selection) {
  const { ref, width } = useWidth()
  const [active, setActive] = useState<number | null>(null)

  // Largest first: the order the keys walk in, and the order labels claim space in.
  const ranked = useMemo(() => [...points].sort((a, b) => b.boxes - a.boxes || a.name.localeCompare(b.name)), [points])

  const height = width < 520 ? 270 : 330
  const pad = { left: 40, right: 14, top: 26, bottom: 40 }
  const xs = niceAxis(Math.max(1, ...ranked.map((p) => p.orders)), width < 520 ? 3 : 5)
  const ys = niceAxis(Math.max(1, ...ranked.map((p) => p.perOrder)), 4)
  const x = (v: number) => pad.left + (v / xs.top) * (width - pad.left - pad.right)
  const y = (v: number) => height - pad.bottom - (v / ys.top) * (height - pad.top - pad.bottom)

  const at = active !== null && active < ranked.length ? active : null

  // Name the largest few and the chosen one, each on the first side of its point that is free.
  const labels = useMemo(() => {
    const placed: (Box & { key: string; text: string; anchor: 'start' | 'end'; bold: boolean })[] = []
    const want = ranked.filter((p, i) => i < NAMED || p.key === selected)
    for (const p of want) {
      const text = clip(p.name, Math.min(190, width * 0.42), 11.5)
      const w = textWidth(text, 11.5) + 4
      const px = x(p.orders), py = y(p.perOrder)
      // clear of the point, and of the ring a chosen point wears
      const d = p.key === selected ? 14 : 9
      const options: { bx: number; by: number; anchor: 'start' | 'end' }[] = [
        { bx: px + d, by: py + 4, anchor: 'start' }, { bx: px - d, by: py + 4, anchor: 'end' },
        { bx: px + 7, by: py - d, anchor: 'start' }, { bx: px - 7, by: py - d, anchor: 'end' },
        { bx: px + 7, by: py + d + 8, anchor: 'start' }, { bx: px - 7, by: py + d + 8, anchor: 'end' },
      ]
      for (const o of options) {
        const box = { x: o.anchor === 'start' ? o.bx : o.bx - w, y: o.by - 11, w, h: 14 }
        if (box.x < pad.left + 2 || box.x + box.w > width - 2 || box.y < 2) continue
        if (placed.some((q) => hits(q, box))) continue
        placed.push({ ...box, key: p.key, text, anchor: o.anchor, bold: p.key === selected })
        break
      }
    }
    return placed
    // x and y are pure functions of width, height and the two axes
  }, [ranked, selected, width, xs.top, ys.top, height])

  const say = (p: PatternPoint) => `${countNoun(p.orders, 'order')}, ${formatRatio(p.perOrder)} boxes per order (${countNoun(p.boxes, 'box', 'boxes')} in all)`
  const shown = at !== null ? ranked[at] : ranked.find((p) => p.key === selected) ?? null

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = (to: number) => { e.preventDefault(); setActive(Math.max(0, Math.min(ranked.length - 1, to))) }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(at === null ? 0 : at + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(at === null ? 0 : at - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(ranked.length - 1)
    else if ((e.key === 'Enter' || e.key === ' ') && at !== null) { e.preventDefault(); onSelect(toggle(selected, ranked[at].key)) }
    else if (e.key === 'Escape') setActive(null)
  }

  const alt = `Scatter plot of ${ranked.length} clients: orders placed against boxes per order. `
    + ranked.slice(0, 3).map((p) => `${p.name}: ${countNoun(p.orders, 'order')} of ${formatRatio(p.perOrder)} boxes`).join('; ') + '.'

  return (
    <div>
      <div ref={ref} tabIndex={0} role="group" onKeyDown={onKey} onBlur={() => setActive(null)} className="rounded-md"
        aria-label="Order pattern by client. Arrow keys move through clients from the largest, Enter chooses one.">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt}
          className="block max-w-full" style={{ fontFamily: 'inherit' }}>
          <text x={0} y={12} fontSize={11} fill="var(--muted)">Boxes per order</text>
          {ticksOf(ys).map((t) => (
            <g key={`y${t}`}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--line-strong)' : 'var(--line)'} />
              <text x={pad.left - 6} y={y(t) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">{formatCount(t)}</text>
            </g>
          ))}
          <line x1={pad.left} x2={pad.left} y1={pad.top} y2={height - pad.bottom} stroke="var(--line-strong)" />
          {ticksOf(xs).map((t) => (
            <g key={`x${t}`}>
              <line x1={x(t)} x2={x(t)} y1={height - pad.bottom} y2={height - pad.bottom + 4} stroke="var(--line-strong)" />
              <text x={x(t)} y={height - pad.bottom + 16} fontSize={11} textAnchor="middle" fill="var(--muted)">{formatCount(t)}</text>
            </g>
          ))}
          <text x={width - pad.right} y={height - 6} fontSize={11} textAnchor="end" fill="var(--muted)">Orders placed in the range</text>

          {/* small clients first, so the large ones are never buried */}
          {[...ranked].reverse().map((p) => {
            const i = ranked.indexOf(p)
            const named = i < NAMED
            const chosen = p.key === selected
            return (
              <g key={p.key}>
                {(chosen || at === i) && (
                  <circle cx={x(p.orders)} cy={y(p.perOrder)} r={chosen ? 9 : 8} fill="none" stroke="var(--ink)"
                    strokeWidth={chosen ? 2 : 1} strokeDasharray={chosen ? undefined : '3 2'} />
                )}
                <circle cx={x(p.orders)} cy={y(p.perOrder)} r={4.5}
                  fill={named ? 'var(--accent-ink)' : 'var(--sales-mark)'} fillOpacity={named ? 1 : 0.45}
                  stroke={named ? 'var(--accent-ink)' : 'var(--sales-mark)'} strokeWidth={1} />
              </g>
            )
          })}
          {labels.map((l) => (
            <text key={l.key} x={l.anchor === 'start' ? l.x : l.x + l.w} y={l.y + 11} fontSize={11.5} textAnchor={l.anchor}
              fontWeight={l.bold ? 700 : 500} fill="var(--ink)" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">{l.text}</text>
          ))}
          {[...ranked].reverse().map((p) => (
            <circle key={p.key} data-client={p.key} cx={x(p.orders)} cy={y(p.perOrder)} r={11} fill="transparent" className="cursor-pointer"
              onClick={() => { setActive(null); onSelect(toggle(selected, p.key)) }}>
              <title>{`${p.name}: ${say(p)}`}</title>
            </circle>
          ))}
        </svg>
      </div>

      <p className="mt-1 min-h-[1.25rem] text-sm" aria-live="polite" aria-label="selected client point">
        {shown && <><span className="font-medium">{shown.name}:</span> {say(shown)}</>}
      </p>

      {/* a table is as wide as its cells whatever its own width says, so the wrapper does the hiding */}
      <div className="sr-only"><table>
        <caption>Orders placed and boxes per order, by client</caption>
        <thead><tr><th>Client</th><th>Orders</th><th>Boxes per order</th><th>Boxes</th></tr></thead>
        <tbody>
          {ranked.map((p) => <tr key={p.key}><td>{p.name}</td><td>{p.orders}</td><td>{formatRatio(p.perOrder)}</td><td>{p.boxes}</td></tr>)}
        </tbody>
      </table></div>
    </div>
  )
}
