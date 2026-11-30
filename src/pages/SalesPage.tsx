import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, CalendarSearch, PackageOpen, X } from 'lucide-react'
import { Empty } from '../app/SectionCard'
import { Spinner } from '../app/Spinner'
import { melbourneToday } from '../lib/payweek'
import {
  bucketsFor, comparisonRange, countNoun, customerRows, DEFAULT_MONTHS, firstOrderDates, formatCount,
  headline, historyStart, lapsedCustomers, longDate, matchingBuckets, MONTH_PRESETS, movers, newCustomers, NO_FILTER, ordersIn, OTHER_SIZE,
  parsePeriod, periodGrain, periodRange, periodWords, pipeline, productRows, seriesFor, shareWords, shortDate, sizeRows,
  totals, trendTitle, useSalesData, wholeShares,
  type MonthPreset, type Period, type Point, type Range, type SalesData, type SalesFilter,
} from '../lib/sales'
import { clientHeadline, clientNames, clientRhythms, clientTotals, dueForReorder, filterWords, scopeWords } from '../lib/salesClients'
import { BarList, type BarRow } from './sales/BarList'
import { ClientsSection } from './sales/ClientsSection'
import { DateMenu } from './sales/DateMenu'
import { KpiStrip } from './sales/KpiStrip'
import { MoversChart } from './sales/MoversChart'
import { OrdersSection } from './sales/OrdersSection'
import { Panel } from './sales/Panel'
import { TrendChart } from './sales/TrendChart'

const TOP_PRODUCTS = 8
const STAGE_WORDS = { in_progress: 'in progress', wrapped: 'wrapped', booked: 'booked' } as const
const SLOT = { day: 'day', week: '7 days', month: 'month' } as const

/** "12 Sept – 3 Nov 2026", with the first year only when it differs. */
const rangeWords = (r: Range) =>
  `${r.from.slice(0, 4) === r.to.slice(0, 4) ? shortDate(r.from) : longDate(r.from)} – ${longDate(r.to)}`

export function SalesPage() {
  const today = melbourneToday()
  const ids = useId()
  const { data, isLoading, error, refetch, isFetching } = useSalesData()

  const [filter, setFilter] = useState<SalesFilter>(NO_FILTER)
  const [metric, setMetric] = useState<keyof Point>('orders')

  const start = useMemo(() => (data ? historyStart(data.orders) : null), [data])

  // The period lives in the address, so a link or a reload lands on the same
  // view. Changes replace the entry: Back leaves the page.
  const [params, setParams] = useSearchParams()
  // Two changes in quick succession must both land, so each builds on the last one made, not the last one drawn.
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params])
  const query = params.toString()
  const period = useMemo(() => parsePeriod(new URLSearchParams(query)), [query])
  const setPeriod = (next: Period) => {
    const p = new URLSearchParams(latest.current)
    p.delete('period'); p.delete('from'); p.delete('to')
    if (next.kind === 'custom') { p.set('from', next.range.from); p.set('to', next.range.to) }
    else if (next.months !== DEFAULT_MONTHS) p.set('period', `${next.months}m`)
    latest.current = p
    setParams(p, { replace: true })
  }
  const showing = periodRange(period, today)

  const filtered = filter.productId !== null || filter.size !== null

  // The head is sticky on a desktop and its height depends on how the filters
  // wrap, so anything that has to clear it reads the real figure.
  const head = useRef<HTMLDivElement>(null)
  const [headH, setHeadH] = useState(0)
  useEffect(() => {
    const el = head.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setHeadH(Math.round(el.getBoundingClientRect().height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div className="pb-10" style={headH > 0 ? { ['--sales-head-h' as string]: `${headH}px` } : undefined}>
      <div ref={head} className="page-head sales-head space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h1 className="page-title">Sales</h1>
          {data && data.orders.length > 0 && (
            <nav aria-label="Sections of this page" className="sales-nav">
              <a href="#sales-overview">Overview</a>
              <a href="#sales-clients">Clients</a>
              <a href="#sales-orders">Orders</a>
            </nav>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2.5">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
            {/* On a phone the presets keep the whole row; a chip for custom dates goes underneath. */}
            <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
              <div role="group" aria-label="Period" className="segment sales-presets">
                {MONTH_PRESETS.map((m) => {
                  const words = m === 1 ? '1 month' : `${m} months`
                  return (
                    <button key={m} type="button" aria-label={words}
                      aria-pressed={period.kind === 'months' && period.months === m}
                      onClick={() => setPeriod({ kind: 'months', months: m })}>
                      <span className="sm:hidden" aria-hidden="true">{m}M</span>
                      <span className="hidden sm:inline" aria-hidden="true">{words}</span>
                    </button>
                  )
                })}
              </div>
              <DateMenu range={{ from: start !== null && showing.from < start ? start : showing.from, to: showing.to }}
                min={start ?? undefined} max={today} onApply={(range) => setPeriod({ kind: 'custom', range })} />
            </div>
            {period.kind === 'custom' && (
              <div role="group" aria-label="Custom dates" className="sales-dates">
                <span className="sales-dates-name"><span className="muted">Dates:</span> <span className="font-semibold">{rangeWords(period.range)}</span></span>
                <button type="button" className="sales-dates-x" aria-label={`Clear these dates and show ${DEFAULT_MONTHS} months`}
                  onClick={() => setPeriod({ kind: 'months', months: DEFAULT_MONTHS })}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          {data && (
            <div className="flex min-w-0 flex-wrap items-end gap-2">
              <div className="min-w-0">
                <label htmlFor={`${ids}-product`} className="field-label block">Product</label>
                <select id={`${ids}-product`} className="field field-sm max-w-[12.5rem]" value={filter.productId ?? ''}
                  onChange={(e) => setFilter({ ...filter, productId: e.target.value || null })}>
                  <option value="">All products</option>
                  {soldProducts(data).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${ids}-size`} className="field-label block">Size</label>
                <select id={`${ids}-size`} className="field field-sm" value={filter.size ?? ''}
                  onChange={(e) => setFilter({ ...filter, size: e.target.value || null })}>
                  <option value="">All sizes</option>
                  {[...data.sizes, OTHER_SIZE].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              {filtered && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter(NO_FILTER)}>Clear filters</button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-[76rem] p-4 md:p-6">
        {isLoading && <div className="py-16 text-center"><Spinner label="Loading sales" /></div>}

        {error && !data && (
          <div role="alert" className="card section-warn flex flex-wrap items-center gap-3 p-4">
            <span className="chip" aria-hidden="true"><AlertTriangle /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Sales figures could not be loaded</p>
              <p className="text-sm muted">The order history did not arrive. Check the connection, then try again.</p>
            </div>
            <button type="button" className="btn btn-plain" disabled={isFetching} onClick={() => void refetch()}>Try again</button>
          </div>
        )}

        {data && data.orders.length === 0 && (
          <Empty icon={PackageOpen} title="No orders on record yet" hint="Sales appear here once the first order is placed." />
        )}

        {data && data.orders.length > 0 && (
          <Report data={data} period={period} filter={filter} setFilter={setFilter} metric={metric} setMetric={setMetric}
            start={start!} today={today} onShowAll={() => { setFilter(NO_FILTER); setPeriod({ kind: 'months', months: 12 as MonthPreset }) }} />
        )}
      </div>
    </div>
  )
}

/** Products that appear on at least one order — a filter for anything else would always be empty. */
function soldProducts(data: SalesData) {
  const sold = new Set<string>()
  for (const o of data.orders) for (const l of o.lines) if (l.product_id) sold.add(l.product_id)
  return data.products.filter((p) => sold.has(p.id))
}

function Report({ data, period, filter, setFilter, metric, setMetric, start, today, onShowAll }: {
  data: SalesData; period: Period; filter: SalesFilter; setFilter: (f: SalesFilter) => void
  metric: keyof Point; setMetric: (m: keyof Point) => void; start: string; today: string; onShowAll: () => void
}) {
  /** The chosen client, by key. One choice drives every view on the page. */
  const [selected, setSelected] = useState<string | null>(null)
  const pane = useRef<HTMLElement>(null)

  // Habits come from every order on record, whatever the range and filters say.
  const names = useMemo(() => clientNames(data.orders), [data])
  const rhythms = useMemo(() => clientRhythms(data.orders, today, names), [data, today, names])
  const due = useMemo(() => dueForReorder(rhythms), [rhythms])

  const view = useMemo(() => {
    const asked = periodRange(period, today)
    // Twelve months can reach back past the first order: the range shown is the part with records in it.
    const range: Range = asked.from < start && asked.to >= start ? { from: start, to: asked.to } : asked
    const prevRange = comparisonRange(period, today)
    // Comparing with a period that starts before the records do would flatter every figure.
    const comparable = prevRange.from >= start
    const current = ordersIn(data.orders, range, filter, data.sizes)
    const previous = comparable ? ordersIn(data.orders, prevRange, filter, data.sizes) : []
    const first = firstOrderDates(data.orders)
    const now = totals(current)
    const before = comparable ? totals(previous) : null
    const { grain, buckets } = bucketsFor(range, periodGrain(period))
    const points = seriesFor(current, buckets)
    // Slot for slot, counted back from each period's last day. Calendar months differ in length, so months are not
    // matched at all, and a slot the period before has no equal of gets no figure rather than a nought.
    const prevBuckets = comparable && grain !== 'month' ? matchingBuckets(buckets, bucketsFor(prevRange, grain).buckets) : null
    const prevPoints = prevBuckets && prevBuckets.map((b) => (b ? seriesFor(previous, [b])[0] : null))
    const products = productRows(current, previous)
    const fresh = range.from > start ? newCustomers(current, range, first) : null
    return {
      range, prevRange, comparable, now, before, grain, buckets, points, prevPoints, prevBuckets, products, current, previous,
      clientLine: clientHeadline(clientTotals(current, previous, names), comparable, fresh, periodWords(period)),
      clientsInRange: totals(ordersIn(data.orders, range, NO_FILTER, data.sizes)).customers,
      // "New" needs a before. A range that starts where the records do would call everyone new.
      fresh,
      sizes: sizeRows(current, previous, data.sizes),
      moved: movers(products, 5),
      customers: customerRows(current, previous, range, first)
        .map((c) => ({ ...c, name: names.get(c.key) ?? c.name, isNew: range.from > start && c.isNew })),
      // Named as everywhere else on the page: the spelling the office uses most, not the first one met.
      lapsed: comparable
        ? lapsedCustomers(current, previous).map((c) => ({ ...c, name: names.get(c.key) ?? c.name }))
          .sort((a, b) => b.prevBoxes - a.prevBoxes || a.name.localeCompare(b.name))
        : [],
    }
  }, [data, period, today, filter, start, names])

  const open = useMemo(() => pipeline(data.orders), [data])
  const colours = useMemo(() => new Map(data.products.map((p) => [p.id, p.colour_hex])), [data])
  const colourOf = (id: string | null) => (id ? colours.get(id) ?? null : null)

  const { range, now, before, comparable, products, sizes, moved } = view
  const span = periodWords(period)
  const slot = SLOT[view.grain]

  const sold = products.filter((p) => p.boxes > 0)
  const top = sold.slice(0, TOP_PRODUCTS)
  const rest = sold.slice(TOP_PRODUCTS)
  const productBars: BarRow[] = [
    ...top.map((p) => ({ key: p.product_id ?? p.key, name: p.name, value: p.boxes, colour: colourOf(p.product_id) })),
    ...(rest.length > 0 ? [{ key: 'rest', name: `${rest.length} other ${rest.length === 1 ? 'product' : 'products'}`, value: rest.reduce((n, p) => n + p.boxes, 0), quiet: true }] : []),
  ]
  // The titles quote the same whole percentages the rows print, so a card never says 17% above a row that says 18%.
  const productShares = wholeShares(productBars.map((r) => r.value), now.boxes)
  const sizeBars: BarRow[] = sizes.filter((s) => s.size !== OTHER_SIZE || s.boxes > 0).map((s) => ({ key: s.size, name: s.size, value: s.boxes }))
  const sizeShares = wholeShares(sizeBars.map((r) => r.value), now.boxes)
  const topSize = [...sizes].sort((a, b) => b.boxes - a.boxes)[0]
  const topSizeAt = topSize ? sizeBars.findIndex((r) => r.key === topSize.size) : -1
  const openOrders = open.reduce((n, s) => n + s.orders, 0)
  const openBoxes = open.reduce((n, s) => n + s.boxes, 0)

  const newestValue = view.points[view.points.length - 1]?.[metric] ?? 0

  const movedTitle = moved.rises.length + moved.falls.length === 0
    ? 'No product moved against the period before'
    : [
        moved.rises[0] && `${moved.rises[0].name} rose most (+${formatCount(moved.rises[0].boxes - moved.rises[0].prev)} boxes)`,
        moved.falls[0] && `${moved.falls[0].name} fell most (−${formatCount(moved.falls[0].prev - moved.falls[0].boxes)})`,
      ].filter(Boolean).join('; ')

  const productName = filter.productId ? data.products.find((p) => p.id === filter.productId)?.name ?? null : null
  const scope = scopeWords(productName, filter.size)
  const filterName = filterWords(productName, filter.size)
  const chosenName = selected ? names.get(selected) ?? selected : null

  const sizePanel = (twoUp: boolean) => (
    <Panel label="Sizes" name="Boxes by bottle size" title={topSize && topSize.boxes > 0 && topSizeAt >= 0 ? `${topSize.size} is ${shareWords(sizeShares[topSizeAt], topSize.boxes)} of boxes` : 'No boxes ordered'}
      about="Boxes ordered by bottle size, smallest first. Choose one to narrow the page to it.">
      <BarList label="Boxes by size" twoUp={twoUp}
        rows={sizeBars}
        total={now.boxes} lead={topSize?.size} selected={filter.size}
        onSelect={(key) => setFilter({ ...filter, size: filter.size === key ? null : key })} />
    </Panel>
  )

  return (
    <div className={`space-y-10 ${selected ? 'pb-20 xl:pb-0' : ''}`}>
      <section id="sales-overview" aria-labelledby="sales-overview-title" className="sales-anchor space-y-6">
        <h2 id="sales-overview-title" className="sr-only">Overview</h2>
        <header>
          <p className="sales-headline">{headline(now, before, span)}</p>
          {view.clientLine && <p className="sales-standfirst mt-3">{view.clientLine}</p>}
          <p className="mt-2 text-sm muted">
            {longDate(range.from)} to {longDate(range.to)}
            {comparable
              ? `, compared with ${longDate(view.prevRange.from)} to ${longDate(view.prevRange.to)}.`
              : `. No earlier period to compare: records start ${longDate(start)}.`}
            {' '}Counted by the day an order was placed.
            {filterName && ` Only ${filterName} is counted: an order counts if it holds boxes of it, and only those boxes are counted.`}
          </p>
        </header>

        <KpiStrip now={now} before={before} newCustomers={view.fresh} />

        <p className="text-sm" aria-label="Not yet sent">
          <span className="font-medium">Not yet sent, as of today:</span>{' '}
          {openOrders === 0
            ? 'nothing is waiting.'
            : <>{countNoun(openOrders, 'order')} holding {countNoun(openBoxes, 'box', 'boxes')} ({open.map((s) => `${formatCount(s.orders)} ${STAGE_WORDS[s.status]}`).join(', ')}).</>}
          {' '}<Link to="/orders" className="font-medium text-[var(--accent-ink)] underline underline-offset-2">Open orders</Link>
        </p>

        {now.orders === 0 ? (
          <div className="card p-4">
            <Empty icon={CalendarSearch} title="No orders in this range"
              hint="Choose a longer period, or clear the product and size filters." />
            <div className="text-center"><button type="button" className="btn btn-secondary" onClick={onShowAll}>Show 12 months, all products</button></div>
          </div>
        ) : (
          <>
            <Panel label="Trend" name={metric === 'orders' ? 'Orders over time' : 'Boxes over time'} title={trendTitle(view.points, view.buckets, view.grain, metric)}
              about={`${metric === 'orders' ? 'Orders placed' : 'Boxes ordered'} per ${slot}. `
                + (newestValue > 0 ? 'The green bar is the newest' : `The newest ${slot} has none, so it has no bar`)
                + (view.prevPoints ? `; a dark tick marks the matching ${slot} in the ${span} before` : '')
                + (view.prevPoints?.some((p) => p === null) ? ', where there is one.' : '.')
                + (view.buckets.some((b) => b.partial) ? ` Hatched bars cover part of a ${view.grain === 'week' ? '7-day block' : view.grain}.` : '')}
              aside={
                <div role="group" aria-label="Measure" className="segment !w-auto shrink-0">
                  <button type="button" className="!flex-none px-4" aria-pressed={metric === 'orders'} onClick={() => setMetric('orders')}>Orders</button>
                  <button type="button" className="!flex-none px-4" aria-pressed={metric === 'boxes'} onClick={() => setMetric('boxes')}>Boxes</button>
                </div>
              }>
              <TrendChart buckets={view.buckets} points={view.points} previous={view.prevPoints} previousBuckets={view.prevBuckets} metric={metric}
                grain={view.grain} previousWords={`the ${span} before`} />
            </Panel>

            {/* Two cards of equal height, then sizes across the full width: no card is left with a hole beside it. */}
            <div className="grid items-stretch gap-6 lg:grid-cols-2 [&>*]:h-full">
              <Panel label="Products" name="Boxes by product" title={top[0] ? `${top[0].name} leads with ${shareWords(productShares[0], top[0].boxes)} of boxes` : 'No boxes ordered'}
                about="Boxes ordered by product, largest first. Choose one to narrow the page to it.">
                <BarList label="Boxes by product" rows={productBars} total={now.boxes} lead={productBars[0]?.key} swatches
                  selected={filter.productId}
                  onSelect={(key) => setFilter({ ...filter, productId: filter.productId === key ? null : key })} />
              </Panel>

              {comparable ? (
                <Panel label="What changed" name="Products that changed most" title={movedTitle}
                  about={`Change in boxes by product against the ${span} before. Rises run right of the line, falls left.`}>
                  {moved.rises.length + moved.falls.length > 0 && <MoversChart movers={moved} colourOf={colourOf} />}
                </Panel>
              ) : sizePanel(false)}
            </div>
            {comparable && sizePanel(true)}
          </>
        )}
      </section>

      <ClientsSection current={view.current} previous={view.previous} comparable={comparable} range={range} span={span}
        buckets={view.buckets} grain={view.grain} sizes={data.sizes} scope={scope} filterWords={filterName}
        clientsInRange={view.clientsInRange} names={names} rhythms={rhythms} due={due}
        customers={view.customers} lapsed={view.lapsed} fresh={view.fresh} colourOf={colourOf}
        selected={selected} onSelect={setSelected} paneRef={pane} />

      <OrdersSection current={view.current} names={names} range={range} scope={scope} selected={selected} onSelect={setSelected} />

      {selected && (
        <div className="sales-selbar" role="region" aria-label="Chosen client">
          <p className="min-w-0 flex-1 truncate text-sm"><span className="muted">Chosen:</span> <span className="font-semibold">{chosenName}</span></p>
          <button type="button" className="btn btn-secondary btn-sm shrink-0"
            onClick={() => { pane.current?.scrollIntoView?.({ block: 'start' }); pane.current?.focus({ preventScroll: true }) }}>
            See details
          </button>
          <button type="button" className="btn btn-plain btn-sm shrink-0" onClick={() => setSelected(null)}>Clear</button>
        </div>
      )}
    </div>
  )
}
