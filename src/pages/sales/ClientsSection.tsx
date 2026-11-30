import { useMemo, useState, type RefObject } from 'react'
import {
  countNoun, formatCount,
  type Bucket, type CustomerRow, type Grain, type LapsedRow, type Range, type SalesOrder,
} from '../../lib/sales'
import {
  activeClients, biggestChanges, changesTitle, clientDetail, clientTotals, concentration, concentrationTitle, dueTitle,
  formatShare, heatBreaks, mixProducts, mixRows, mixTitle, orderPattern, patternTitle, RHYTHM_ROWS, rhythmRows, rhythmTitle, SHARE_BREAKS,
  type DueRow, type Rhythm,
} from '../../lib/salesClients'
import { ChangeDumbbell } from './ChangeDumbbell'
import { ClientButton } from './ClientButton'
import { ClientPane } from './ClientPane'
import { ConcentrationBar } from './ConcentrationBar'
import { CustomerTable } from './CustomerTable'
import { DueTable } from './DueTable'
import { OrderScatter } from './OrderScatter'
import { Nothing, Panel } from './Panel'
import { RhythmHeatmap, type HeatColumn } from './RhythmHeatmap'
import type { Selection } from './chartKit'

type Mode = 'time' | 'product'
type Order = 'boxes' | 'overdue'

const SLOT: Record<Grain, { word: string; axis: string; key: string }> = {
  day: { word: 'day', axis: 'Day placed', key: 'Boxes in a day' },
  week: { word: '7 days', axis: '7 days starting', key: 'Boxes in 7 days' },
  month: { word: 'month', axis: 'Month placed', key: 'Boxes in a month' },
}

/**
 * What clients order: how much rides on a few of them, who moved, how regularly
 * each one orders, what kind of orderer each is, and who has gone quiet. Every
 * view chooses the same client, whose detail sits in the pane.
 */
export function ClientsSection({
  current, previous, comparable, range, span, buckets, grain, sizes, scope, filterWords, clientsInRange,
  names, rhythms, due, customers, lapsed, fresh, colourOf, selected, onSelect, paneRef,
}: {
  current: SalesOrder[]; previous: SalesOrder[]; comparable: boolean
  range: Range; buckets: Bucket[]; grain: Grain; sizes: string[]
  /** How the period is named: "3 months", "month", "53 days". */
  span: string
  /** ", 5L only" for titles, and "5L" for sentences; both empty with no filter. */
  scope: string; filterWords: string
  /** Clients with any order in the range, ignoring the product and size filter. */
  clientsInRange: number
  names: Map<string, string>; rhythms: Map<string, Rhythm>; due: DueRow[]
  customers: CustomerRow[]; lapsed: LapsedRow[]; fresh: number | null
  colourOf: (id: string | null) => string | null
  paneRef: RefObject<HTMLElement | null>
} & Selection) {
  const [mode, setMode] = useState<Mode>('time')
  const [order, setOrder] = useState<Order>('boxes')

  const view = useMemo(() => {
    const totals = clientTotals(current, previous, names)
    const active = activeClients(totals)
    const top = active.slice(0, RHYTHM_ROWS)
    const products = mixProducts(current)
    return {
      totals, active, top, products,
      conc: concentration(totals),
      changes: biggestChanges(totals),
      rhythm: rhythmRows(current, buckets, top),
      mix: mixRows(current, products, top),
      points: orderPattern(totals),
    }
  }, [current, previous, names, buckets])

  const beforeWords = `the ${span} before`
  const chosenName = selected ? names.get(selected) ?? selected : null
  const chosen = selected && chosenName ? { key: selected, name: chosenName } : null
  const chosenTotal = selected ? view.totals.find((r) => r.key === selected) ?? { key: selected, name: chosenName!, orders: 0, boxes: 0, prevOrders: 0, prevBoxes: 0 } : null
  const detail = useMemo(() => (selected ? clientDetail(selected, current, previous, sizes) : null), [selected, current, previous, sizes])

  const n = view.active.length
  // What a view is showing, out of what: under a filter the denominator is every client in the range.
  const of = (shown: number, what: string) => (filterWords
    ? `${formatCount(shown)} of ${countNoun(clientsInRange, 'client')} in this range ${what}. Only ${filterWords} is counted.`
    : `${formatCount(shown)} of ${countNoun(n, 'client')} in this range ${what}.`)

  // The heat map keeps its 20 clients and only reorders them.
  const sortRows = <T extends { key: string }>(rows: T[]): T[] => {
    if (order === 'boxes') return rows
    const lateness = (key: string) => {
      const r = rhythms.get(key)
      return r && r.usualGap !== null && r.usualGap > 0 ? r.daysSince / r.usualGap : -1
    }
    return [...rows].sort((a, b) => lateness(b.key) - lateness(a.key))
  }
  const heatRows = sortRows(mode === 'time' ? view.rhythm : view.mix)
  const timeColumns: HeatColumn[] = buckets.map((b) => ({ key: b.from, label: `${b.label}${b.partial ? ' (part)' : ''}`, tick: b.tick }))
  const productColumns: HeatColumn[] = view.products.map((p) => ({ key: p.key, label: p.name, tick: p.name }))
  const g = view.conc.groups

  return (
    <section id="sales-clients" aria-labelledby="sales-clients-title" className="sales-section sales-anchor">
      <h2 id="sales-clients-title" className="sales-section-title">Clients</h2>
      <p className="mt-1 max-w-[70ch] text-sm muted">
        Who is behind the figures above. Choose a client in any chart or table and every view marks it; its detail
        opens in the client pane.
      </p>

      <div className="sales-clients mt-4">
        <div className="min-w-0 space-y-6">
          {n === 0 ? (
            <div className="card p-4">
              <Nothing>
                No client ordered{filterWords ? ` ${filterWords}` : ''} in this range, so there is nothing to draw: 0 of {countNoun(clientsInRange, 'client')} shown.
                Choose a longer period{filterWords ? ' or clear the filters' : ''}.
              </Nothing>
            </div>
          ) : (
            <>
              <Panel label="Concentration" name="How much the biggest clients order" title={concentrationTitle(view.conc, scope, chosenTotal)}
                about={view.conc.boxes === 0 ? 'Share of the boxes ordered in this range, by client.'
                  : `Of the ${countNoun(view.conc.boxes, 'box', 'boxes')} ordered: ` + [
                    g[0].clients > 0 && `the top ${formatCount(g[0].clients)} ${g[0].clients === 1 ? 'client' : 'clients'} ordered ${formatShare(g[0].share)}`,
                    g[1].clients > 0 && `the next ${formatCount(g[1].clients)} ordered ${formatShare(g[1].share)}`,
                    g[2].clients > 0 && `the other ${formatCount(g[2].clients)} ordered ${formatShare(g[2].share)}`,
                  ].filter(Boolean).join(', ') + '.'}
                count={of(n, 'counted')}>
                {view.conc.boxes === 0
                  ? <Nothing>These orders hold no boxes, so there is no share to split.</Nothing>
                  : <ConcentrationBar c={view.conc} selected={selected} onSelect={onSelect} />}
              </Panel>

              {comparable && (
                <Panel label="Who changed" name="Clients who changed most" title={changesTitle(view.changes.rows, scope, chosenTotal, span)}
                  about={`Boxes ordered by each client in ${beforeWords} and in this period, on one scale from zero. Largest rise first, largest fall last.`}
                  count={view.changes.moved === 0 ? undefined
                    : `${formatCount(view.changes.rows.length)} of ${countNoun(view.changes.moved, 'client')} whose boxes changed are shown: the largest changes.`
                      + (filterWords ? ` Only ${filterWords} is counted.` : '')}>
                  {view.changes.rows.length === 0
                    ? <Nothing>Every client ordered exactly as many boxes as in {beforeWords}: 0 of {countNoun(view.totals.length, 'client')} changed.</Nothing>
                    : <ChangeDumbbell rows={view.changes.rows} beforeWords={beforeWords} selected={selected} onSelect={onSelect} />}
                </Panel>
              )}

              <Panel label="Ordering rhythm" name="When each client orders"
                title={mode === 'time' ? rhythmTitle(heatRows, grain, scope, chosen) : mixTitle(heatRows, view.products, scope, chosen)}
                about={mode === 'time'
                  ? `One row per client, one column per ${SLOT[grain].word}. Deeper colour means more boxes; a dot means no boxes ordered.`
                  : 'One row per client, one column per product. Deeper colour means a larger share of that client’s own boxes; a dot means none.'}
                count={of(heatRows.length, `shown: the largest by boxes${order === 'overdue' ? ', the most overdue first (whole history, as of today)' : ''}`)
                  + (mode === 'product' ? ` ${formatCount(view.products.length)} best-selling products shown.` : '')}
                aside={
                  <div className="flex flex-wrap gap-2">
                    <div role="group" aria-label="Columns" className="segment !w-auto shrink-0">
                      <button type="button" className="!flex-none px-3" aria-pressed={mode === 'time'} onClick={() => setMode('time')}>Over time</button>
                      <button type="button" className="!flex-none px-3" aria-pressed={mode === 'product'} onClick={() => setMode('product')}>By product</button>
                    </div>
                    <div role="group" aria-label="Row order" className="segment !w-auto shrink-0">
                      <button type="button" className="!flex-none px-3" aria-pressed={order === 'boxes'} onClick={() => setOrder('boxes')}>Largest first</button>
                      <button type="button" className="!flex-none px-3" aria-pressed={order === 'overdue'} onClick={() => setOrder('overdue')}>Most overdue first</button>
                    </div>
                  </div>
                }>
                {mode === 'product' && view.products.length === 0
                  ? <Nothing>These orders hold no boxes, so there is no product split to show.</Nothing>
                  : <RhythmHeatmap rows={heatRows} selected={selected} onSelect={onSelect}
                      columns={mode === 'time' ? timeColumns : productColumns}
                      breaks={mode === 'time' ? heatBreaks(heatRows.flatMap((r) => r.cells)) : SHARE_BREAKS}
                      asShare={mode === 'product'}
                      xTitle={mode === 'time' ? SLOT[grain].axis : 'Product, best seller first'}
                      keyTitle={mode === 'time' ? SLOT[grain].key : 'Share of the client’s boxes'}
                      slotWord={SLOT[grain].word} />}
              </Panel>

              <Panel label="Order pattern" name="How often and how much each client orders" title={patternTitle(view.points, scope, chosen)}
                about="One point per client: orders placed across, boxes per order up. Often and small sits low on the right, seldom and large high on the left. The five largest clients are named."
                count={of(view.points.length, 'shown')}>
                {view.points.length < 2
                  ? <Nothing>Only one client ordered, so there is no pattern to compare: {view.points[0].name} placed {countNoun(view.points[0].orders, 'order')}.</Nothing>
                  : <OrderScatter points={view.points} selected={selected} onSelect={onSelect} />}
              </Panel>
            </>
          )}
        </div>

        <ClientPane ref={paneRef} name={chosenName} detail={detail} rhythm={selected ? rhythms.get(selected) ?? null : null}
          range={range} comparable={comparable} beforeWords={beforeWords} scope={scope} colourOf={colourOf}
          onClear={() => onSelect(null)} />
      </div>

      <div className="mt-6 space-y-6">
        <Panel label="Due a reorder" name="Clients due a reorder" title={dueTitle(due, chosen)}
          about="Where to look next. Clients with 3 or more orders on record who have now gone more than 1.5 times their own usual gap without ordering. Worked out from every order on record as of today; the date, product and size filters do not apply."
          count={due.length > 0 ? `${formatCount(due.length)} of the ${countNoun([...rhythms.values()].filter((r) => r.orders >= 3).length, 'client')} with 3 or more orders ${due.length === 1 ? 'is' : 'are'} overdue. Usual means the middle value.` : undefined}>
          {due.length === 0
            ? <Nothing>Nobody with 3 or more orders is past 1.5 times their usual gap today.</Nothing>
            : <DueTable rows={due} selected={selected} onSelect={onSelect} />}
        </Panel>

        {n > 0 && (
          <Panel label="Client list" name="All clients in this period"
            title={`${countNoun(n, 'client')} ordered${fresh !== null ? `, ${formatCount(fresh)} for the first time` : ''}${scope}`}
            about={comparable ? `Boxes are compared with ${beforeWords}. A row chooses its client.` : 'Every client with an order in this range. A row chooses its client.'}>
            <CustomerTable rows={customers} comparable={comparable} selected={selected} onSelect={onSelect} />
            {lapsed.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-medium">
                  {countNoun(lapsed.length, 'client')} ordered in {beforeWords} and not since
                </summary>
                <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {lapsed.slice(0, 12).map((c) => (
                    <li key={c.key} className="flex justify-between gap-3 border-b border-[var(--line)] py-1">
                      <ClientButton id={c.key} name={c.name} selected={selected} onSelect={onSelect} className="min-w-0 truncate" />
                      <span className="shrink-0 muted">{formatCount(c.prevBoxes)} boxes then</span>
                    </li>
                  ))}
                </ul>
                {lapsed.length > 12 && <p className="mt-2 muted">Largest 12 shown.</p>}
              </details>
            )}
          </Panel>
        )}
      </div>
    </section>
  )
}
