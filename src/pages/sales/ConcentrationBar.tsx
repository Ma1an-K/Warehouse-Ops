import { formatCount } from '../../lib/sales'
import { formatShare, type Concentration, type ConcentrationGroup } from '../../lib/salesClients'
import { textWidth, toggle, useWidth, type Selection } from './chartKit'

const FILL: Record<ConcentrationGroup['id'], string> = { top: 'var(--sales-heat-4)', next: 'var(--sales-heat-2)', rest: 'var(--sales-heat-1)' }

const nameOf = (g: ConcentrationGroup): string =>
  g.id === 'top' ? `Top ${formatCount(g.clients)} ${g.clients === 1 ? 'client' : 'clients'}`
    : g.id === 'next' ? `Next ${formatCount(g.clients)}`
      : `Other ${formatCount(g.clients)} ${g.clients === 1 ? 'client' : 'clients'}`

const figureOf = (g: ConcentrationGroup): string => `${formatShare(g.share)} · ${formatCount(g.boxes)} boxes`

/**
 * One bar that is the whole period's boxes, cut where the top five clients end
 * and where the next fifteen end. Three parts of one real whole, each labelled
 * in place: on a wide screen above its own part, on a narrow one in a short list
 * keyed by the part's shade.
 */
export function ConcentrationBar({ c, selected, onSelect }: { c: Concentration } & Selection) {
  const { ref, width } = useWidth()
  const groups = c.groups.filter((g) => g.clients > 0)
  const GAP = 2
  let x = 0
  const parts = groups.map((g) => {
    const w = Math.max(2, g.share * width - GAP)
    const part = { g, x, w }
    x += g.share * width
    return part
  })
  // Labels go above the bar only when every one of them fits over its own part.
  const above = parts.every((p) => p.w >= Math.max(textWidth(nameOf(p.g), 12.5), textWidth(figureOf(p.g), 12)) + 8)
  const top = above ? 36 : 0
  const BAR = 26
  const height = top + BAR + 38
  const alt = `One bar split by share of boxes: ${groups.map((g) => `${nameOf(g)} ${formatShare(g.share)}`).join(', ')}.`

  return (
    <div>
      <div ref={ref}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt} className="block max-w-full" style={{ fontFamily: 'inherit' }}>
          {parts.map(({ g, x: px, w }) => (
            <g key={g.id}>
              {above && (
                <>
                  <text x={px} y={13} fontSize={12.5} fontWeight={600} fill="var(--ink)">{nameOf(g)}</text>
                  <text x={px} y={29} fontSize={12} fill="var(--muted)">{figureOf(g)}</text>
                </>
              )}
              <rect x={px} y={top} width={w} height={BAR} fill={FILL[g.id]} stroke="var(--sales-heat-3)" strokeWidth={1}>
                <title>{`${nameOf(g)}: ${figureOf(g)}`}</title>
              </rect>
            </g>
          ))}
          {/* the scale: a whole, in quarters */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={Math.min(width - 0.5, Math.max(0.5, t * width))} x2={Math.min(width - 0.5, Math.max(0.5, t * width))}
                y1={top + BAR + 2} y2={top + BAR + 6} stroke="var(--line-strong)" />
              <text x={t * width} y={top + BAR + 18} fontSize={11} fill="var(--muted)"
                textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}>{t * 100}%</text>
            </g>
          ))}
          <text x={0} y={top + BAR + 33} fontSize={11} fill="var(--muted)">Share of boxes ordered</text>
        </svg>
      </div>

      {!above && (
        <ul className="mt-1 space-y-1 text-sm">
          {groups.map((g) => (
            <li key={g.id} className="flex items-baseline gap-2">
              <span aria-hidden="true" className="sales-key self-center" style={{ background: FILL[g.id] }} />
              <span className="font-medium">{nameOf(g)}</span>
              <span className="muted">{figureOf(g)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 text-sm">
        <p className="muted">The top {c.top.length === 1 ? 'client' : formatCount(c.top.length)}, largest first:</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {c.top.map((r) => (
            <li key={r.key}>
              <button type="button" className="sales-chip" aria-pressed={selected === r.key} onClick={() => onSelect(toggle(selected, r.key))}>
                {r.name} <span className="muted tabular-nums">{formatCount(r.boxes)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
