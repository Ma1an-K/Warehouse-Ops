import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import type { SalesData, SalesLine, SalesOrder, SalesStatus } from '../lib/sales'
import { downloadCsv } from '../lib/salesCsv'
import { SalesPage } from './SalesPage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-11-23',
}))

const state: { data?: SalesData; isLoading: boolean; error: Error | null } = { isLoading: false, error: null }
const refetch = vi.fn()
vi.mock('../lib/sales', async (orig) => ({
  ...(await orig<typeof import('../lib/sales')>()),
  useSalesData: () => ({ ...state, refetch, isFetching: false }),
}))

vi.mock('../lib/salesCsv', async (orig) => ({
  ...(await orig<typeof import('../lib/salesCsv')>()),
  downloadCsv: vi.fn(),
}))

const line = (product: 'floor' | 'urine', size: string, qty: number, is_empty = false): SalesLine =>
  ({ product_id: product, product_name: product === 'floor' ? 'Neutral Floor Wash' : 'Odour Neutraliser', size_code: size, qty, is_empty })
let seq = 0
const order = (customer: string, placed_on: string, lines: SalesLine[], status: SalesStatus = 'sent'): SalesOrder =>
  ({ id: `o${++seq}`, customer, invoice: null, placed_on, status, lines })

// Today is 23 Nov 2026. The default 3 months run 24 Aug – 23 Nov; the 3 before, 24 May – 23 Aug.
const DATA: SalesData = {
  products: [
    { id: 'floor', name: 'Neutral Floor Wash', colour_hex: '#00e608' },
    { id: 'urine', name: 'Odour Neutraliser', colour_hex: '#fdf202' },
    { id: 'unsold', name: 'Never Ordered', colour_hex: null },
  ],
  sizes: ['750ml', '5L', '20L'],
  orders: [
    // long ago: makes Acme and Bright old customers and gives the history a start
    order('Acme', '2026-01-13', [line('floor', '5L', 1)]),
    // previous period: 2 orders, 20 boxes, 2 customers
    order('Acme', '2026-06-10', [line('floor', '5L', 12)]),
    order('Bright', '2026-07-01', [line('urine', '750ml', 8)]),
    // current period: 4 orders, 30 boxes, 3 customers, 1 new
    order('Acme', '2026-09-01', [line('floor', '5L', 10)]),
    order('acme ', '2026-10-06', [line('floor', '5L', 6), line('urine', '750ml', 4)]),
    order('Corner Store', '2026-11-02', [line('urine', '750ml', 7), line('urine', '750ml', 40, true)]),
    order('Dee', '2026-11-20', [line('floor', '20L', 3)], 'wrapped'),
  ],
}

/** The address the page has put itself at, so a test can read it. */
function Where() {
  const { pathname, search } = useLocation()
  return <p aria-label="address">{pathname}{search}</p>
}
const SEPT = new Date('2026-09-01').toLocaleDateString('en-GB', { month: 'short' })
const show = (at = '/sales') => render(<MemoryRouter initialEntries={[at]}><SalesPage /><Where /></MemoryRouter>)
const address = () => screen.getByLabelText('address').textContent
const figure = (name: string) => screen.getByRole('group', { name })

const panel = (name: string) => screen.getByRole('region', { name })
/** A mark inside a chart: charts are drawn in SVG, so their marks are found by what they carry. */
const mark = (within_: HTMLElement, selector: string) => within_.querySelector(selector) as SVGElement
const pane = () => panel('Client detail')

beforeEach(() => { state.data = DATA; state.isLoading = false; state.error = null; refetch.mockClear(); vi.mocked(downloadCsv).mockClear() })

test('opens on the last 3 months and says how sales are going', () => {
  show()
  expect(within(screen.getByRole('group', { name: 'Period' })).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
    .toEqual(['1 month', '3 months', '6 months', '9 months', '12 months'])
  expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  // the dates are behind the three dots, not on the page
  expect(screen.queryByLabelText('From')).toBeNull()
  expect(screen.getByText('Orders are up 100% on the 3 months before, and boxes are up 50%.')).toBeInTheDocument()
  expect(screen.getByText(/^24 Aug 2026 to 23 Nov 2026, compared with 24 May 2026 to 23 Aug 2026\./)).toBeInTheDocument()
  expect(address()).toBe('/sales')
})

test('a preset of months sets the range, its comparison, the wording and the address', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: '1 month' }))
  expect(screen.getByRole('button', { name: '1 month' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(new RegExp(`^24 Oct 2026 to 23 Nov 2026, compared with 24 ${SEPT} 2026 to 23 Oct 2026\\.`))).toBeInTheDocument()
  expect(address()).toBe('/sales?period=1m')
  // Corner Store and Dee now; Acme's 6 Oct order is the month before
  expect(figure('Orders placed')).toHaveTextContent('2▲up 100% from 1')
  expect(screen.getByText('Orders are up 100% on the month before, while boxes are level.')).toBeInTheDocument()
  expect(panel('What changed')).toHaveTextContent('against the month before')
  // a month is read day by day
  expect(screen.getByLabelText('selected bar')).toHaveTextContent('Mon 23 Nov: 0 orders. Matching day in the month before: 0 (Fri 23 Oct)')
  // nothing was placed on the newest day, so there is no green bar to point at
  expect(panel('Trend')).toHaveTextContent('The newest day has none, so it has no bar')
  expect(panel('Trend')).not.toHaveTextContent('The green bar is the newest')
  expect(panel('Trend')).toHaveTextContent('a dark tick marks the matching day in the month before, where there is one.')
  // the "0" for the newest day is drawn over the newest day's own slot (the chart is 640 wide here, 31 slots)
  const zero = [...within(panel('Trend')).getByRole('img').querySelectorAll('text')].find((t) => t.textContent === '0' && t.getAttribute('font-weight') === '600')!
  expect(Number(zero.getAttribute('x'))).toBeCloseTo(30 * (640 / 31) + 640 / 62, 5)
  // 31 days against the 30 before: the oldest day has no match, and is not given a nought
  screen.getByRole('group', { name: /orders over time/i }).focus()
  await userEvent.keyboard('{Home}')
  expect(screen.getByLabelText('selected bar')).toHaveTextContent('Sat 24 Oct: 0 orders. No matching day in the month before')
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByLabelText('selected bar')).toHaveTextContent(new RegExp(`Sun 25 Oct: 0 orders\\. Matching day in the month before: 0 \\(Thu 24 ${SEPT}\\)`))
  expect(within(panel('Ordering rhythm')).getByRole('heading', { name: /of the 31 days$/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '3 months' }))
  expect(address()).toBe('/sales')
})

test('six months and longer reach past the first order: no comparison, and the page says why', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: '6 months' }))
  expect(address()).toBe('/sales?period=6m')
  expect(screen.getByText(/^24 May 2026 to 23 Nov 2026\. No earlier period to compare: records start 13 Jan 2026\./)).toBeInTheDocument()
  expect(figure('Orders placed')).toHaveTextContent('6No earlier period to compare')
  expect(screen.getByText('6 orders and 50 boxes in this range.')).toBeInTheDocument()
  // by calendar month, with the part months at each end said to be part
  screen.getByRole('group', { name: /orders over time/i }).focus()
  await userEvent.keyboard('{Home}')
  expect(screen.getByLabelText('selected bar')).toHaveTextContent('May 2026 (part): 0 orders')
  expect(within(panel('Ordering rhythm')).getByRole('heading', { name: /of the 7 calendar months$/ })).toBeInTheDocument()
})

test('the three dots open a date menu: focus goes in, Escape closes it and hands focus back', async () => {
  show()
  const dots = screen.getByRole('button', { name: 'Choose dates' })
  expect(dots).toHaveAttribute('aria-expanded', 'false')
  dots.focus()
  await userEvent.keyboard('{Enter}')
  expect(dots).toHaveAttribute('aria-expanded', 'true')
  const menu = screen.getByRole('dialog', { name: 'Choose dates' })
  expect(within(menu).getByLabelText('From')).toHaveFocus()
  expect(within(menu).getByLabelText('From')).toHaveValue('2026-08-24')
  expect(within(menu).getByLabelText('To')).toHaveValue('2026-11-23')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(dots).toHaveFocus()

  // a click outside closes it too
  await userEvent.click(dots)
  expect(screen.getByRole('dialog', { name: 'Choose dates' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('heading', { name: 'Sales' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('custom dates apply only on Apply, show as a chip with no preset lit, and compare with as many days before', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Choose dates' }))
  const menu = screen.getByRole('dialog', { name: 'Choose dates' })
  fireEvent.change(within(menu).getByLabelText('From'), { target: { value: '2026-11-01' } })
  // nothing moves until Apply
  expect(figure('Orders placed')).toHaveTextContent('4')
  await userEvent.click(within(menu).getByRole('button', { name: 'Apply' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Choose dates' })).toHaveFocus()
  expect(address()).toBe('/sales?from=2026-11-01&to=2026-11-23')
  for (const b of within(screen.getByRole('group', { name: 'Period' })).getAllByRole('button')) expect(b).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('group', { name: 'Custom dates' })).toHaveTextContent('Dates: 1 Nov – 23 Nov 2026')
  // 23 days, so the 23 days before
  expect(screen.getByText(/^1 Nov 2026 to 23 Nov 2026, compared with 9 Oct 2026 to 31 Oct 2026\./)).toBeInTheDocument()
  expect(figure('Orders placed')).toHaveTextContent('2Up from none')
  expect(panel('What changed')).toHaveTextContent('against the 23 days before')

  await userEvent.click(screen.getByRole('button', { name: 'Clear these dates and show 3 months' }))
  expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('group', { name: 'Custom dates' })).toBeNull()
  expect(address()).toBe('/sales')
})

test('a backwards range is refused in plain words and cannot be applied', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Choose dates' }))
  const menu = screen.getByRole('dialog', { name: 'Choose dates' })
  fireEvent.change(within(menu).getByLabelText('From'), { target: { value: '2026-11-30' } })
  expect(within(menu).getByRole('alert')).toHaveTextContent('From must be on or before To.')
  expect(within(menu).getByRole('button', { name: 'Apply' })).toBeDisabled()
  expect(figure('Orders placed')).toHaveTextContent('4')
})

test('All time, in the date menu, runs from the first order to today', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Choose dates' }))
  await userEvent.click(screen.getByRole('button', { name: 'All time' }))
  expect(address()).toBe('/sales?from=2026-01-13&to=2026-11-23')
  expect(figure('Orders placed')).toHaveTextContent('7No earlier period to compare')
})

test('the period in the address is restored, and so are custom dates', () => {
  const first = show('/sales?period=6m')
  expect(screen.getByRole('button', { name: '6 months' })).toHaveAttribute('aria-pressed', 'true')
  expect(figure('Orders placed')).toHaveTextContent('6')
  first.unmount()
  show('/sales?from=2026-11-01&to=2026-11-23')
  expect(screen.getByRole('group', { name: 'Custom dates' })).toHaveTextContent('1 Nov – 23 Nov 2026')
  expect(figure('Orders placed')).toHaveTextContent('2')
})

test('an unknown period or a backwards range in the address is the default, quietly', () => {
  const first = show('/sales?period=7m')
  expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  first.unmount()
  show('/sales?from=2026-11-23&to=2026-11-01')
  expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('group', { name: 'Custom dates' })).toBeNull()
})

test('every key figure carries the previous period beside it', () => {
  show()
  expect(figure('Orders placed')).toHaveTextContent('4▲up 100% from 2')
  // 10 + 6 + 4 + 7 + 3; the 40 empty bottles are not boxes
  expect(figure('Boxes ordered')).toHaveTextContent('30▲up 50% from 20')
  expect(figure('Boxes per order')).toHaveTextContent('7.5▼down 25% from 10.0')
  // "Acme" and "acme " are one customer
  expect(figure('Active clients')).toHaveTextContent('3▲up 50% from 2')
  expect(figure('Active clients')).toHaveTextContent('2 ordering for the first time')
})

test('the newest bar is the green one even when it covers part of a month', async () => {
  show('/sales?period=12m')
  const trend = panel('Trend')
  expect(trend).toHaveTextContent('The green bar is the newest. Hatched bars cover part of a month.')
  const svg = within(trend).getByRole('img')
  const bars = [...svg.querySelectorAll('rect[stroke]')] as SVGElement[]
  // January (from the 13th) and November (to the 23rd) are part months: both hatched, only the newest in green
  const newest = bars[bars.length - 1]
  expect(newest).toHaveAttribute('stroke', 'var(--accent-ink)')
  const pattern = svg.querySelector(`pattern[id="${/url\(#(.+)\)/.exec(newest.getAttribute('fill')!)![1]}"]`)!
  expect(pattern.querySelector('rect:last-child')).toHaveAttribute('fill', 'var(--accent-ink)')
  expect(bars[0]).toHaveAttribute('stroke', 'var(--sales-mark)')
})

test('orders not yet sent are counted whatever the range', async () => {
  show()
  expect(screen.getByLabelText('Not yet sent')).toHaveTextContent('1 order holding 3 boxes (0 in progress, 1 wrapped, 0 booked)')
  await userEvent.click(screen.getByRole('button', { name: '1 month' }))
  expect(screen.getByLabelText('Not yet sent')).toHaveTextContent('1 order holding 3 boxes')
})

test('the trend can be read bar by bar from the keyboard', async () => {
  show()
  const readout = screen.getByLabelText('selected bar')
  expect(readout).toHaveTextContent('17 Nov – 23 Nov: 1 order. Matching 7 days in the 3 months before: 0')
  screen.getByRole('group', { name: /orders over time/i }).focus()
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}')
  expect(readout).toHaveTextContent('27 Oct – 2 Nov: 1 order')
  await userEvent.keyboard('{Home}')
  // 92 days are thirteen blocks of 7 and one day over, at the old end
  expect(readout).toHaveTextContent('24 Aug (part): 0 orders')
})

test('the measure switch turns the trend to boxes', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Boxes' }))
  expect(screen.getByRole('button', { name: 'Boxes' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('selected bar')).toHaveTextContent('17 Nov – 23 Nov: 3 boxes')
})

test('products are ranked by boxes and sizes keep their catalogue order', () => {
  show()
  const products = within(screen.getByRole('list', { name: 'Boxes by product' })).getAllByRole('listitem')
  expect(products.map((li) => li.textContent)).toEqual(['Neutral Floor Wash1963%', 'Odour Neutraliser1137%'])
  const sizes = within(screen.getByRole('list', { name: 'Boxes by size' })).getAllByRole('listitem')
  expect(sizes.map((li) => li.textContent)).toEqual(['750ml1137%', '5L1653%', '20L310%'])
  expect(screen.getByRole('heading', { name: 'Neutral Floor Wash leads with 63% of boxes' })).toBeInTheDocument()
})

test('each bar is as long as the share printed beside it, on a full-width track', () => {
  show()
  const width = (li: HTMLElement) => (li.querySelector('.sales-track > .sales-bar') as HTMLElement | null)?.style.width ?? null
  const products = within(screen.getByRole('list', { name: 'Boxes by product' })).getAllByRole('listitem')
  // 19 and 11 of 30 boxes: the leader is 63% of the track, not all of it
  expect(products.map(width).map((w) => Number.parseFloat(w!).toFixed(2))).toEqual(['63.33', '36.67'])
  const sizes = within(screen.getByRole('list', { name: 'Boxes by size' })).getAllByRole('listitem')
  expect(sizes.map(width).map((w) => Number.parseFloat(w!).toFixed(2))).toEqual(['36.67', '53.33', '10.00'])
  // every row has the track its bar is a part of
  for (const li of [...products, ...sizes]) expect(li.querySelector('.sales-track')).not.toBeNull()
})

test('the row for the other products gets the bar its share earns, and the shares never exceed 100', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `Product ${i}`, colour_hex: null }))
  state.data = {
    ...DATA, products: many,
    orders: [order('Acme', '2026-11-02', many.map((p, i) => ({ product_id: p.id, product_name: p.name, size_code: '5L', qty: i === 0 ? 30 : 10, is_empty: false })))],
  }
  show()
  const rows = within(screen.getByRole('list', { name: 'Boxes by product' })).getAllByRole('listitem')
  const other = rows[rows.length - 1]
  // 8 named products and 2 others: 30 + 7 × 10 + 20 of 120 boxes
  expect(other).toHaveTextContent('2 other products2017%')
  expect(Number.parseFloat((other.querySelector('.sales-track > .sales-bar') as HTMLElement).style.width)).toBeCloseTo((20 / 120) * 100, 5)
  // the share is the last figure on each row's first line
  const printed = rows.map((li) => Number.parseInt(li.querySelector('.sales-row > span:first-child > span:last-child')!.textContent!, 10))
  expect(printed).toEqual([25, 8, 8, 8, 8, 8, 8, 8, 17])
  expect(printed.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(100)
  expect(screen.getByRole('heading', { name: 'Product 0 leads with 25% of boxes' })).toBeInTheDocument()
})

test('what changed lists rises and falls with their sign', () => {
  show()
  const rows = within(screen.getByRole('list', { name: /biggest changes/i })).getAllByRole('listitem')
  expect(rows.map((li) => li.textContent)).toEqual([
    'Neutral Floor Wash12 then, 19 now+7',
    'Odour Neutraliser8 then, 11 now+3',
  ])
})

test('choosing a product narrows every figure to it', async () => {
  show()
  await userEvent.selectOptions(screen.getByLabelText('Product'), 'Odour Neutraliser')
  expect(figure('Orders placed')).toHaveTextContent('2▲up 100% from 1')
  expect(figure('Boxes ordered')).toHaveTextContent('11▲up 38% from 8')
  expect(figure('Active clients')).toHaveTextContent('2')
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(figure('Orders placed')).toHaveTextContent('4▲up 100% from 2')
})

test('a product bar is a button that filters, and the filter only offers products that sold', async () => {
  show()
  expect(screen.queryByRole('option', { name: 'Never Ordered' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /^Neutral Floor Wash: 19 boxes/ }))
  expect(screen.getByLabelText('Product')).toHaveValue('floor')
  expect(figure('Boxes ordered')).toHaveTextContent('19')
})

test('the client table compares with before, flags new clients and sorts', async () => {
  show()
  const table = screen.getByRole('table', { name: 'Clients in this range' })
  const names = () => within(table).getAllByRole('row').slice(1).map((r) => r.querySelector('td')!.textContent)
  expect(names()).toEqual(['Acme', 'Corner StoreNew', 'DeeNew'])
  const acme = within(table).getByText('Acme').closest('tr')!
  expect(within(acme).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Acme', '2', '20', '12', '+8', '6 Oct'])
  await userEvent.click(within(table).getByRole('button', { name: 'Sort by client' }))
  expect(names()).toEqual(['Acme', 'Corner StoreNew', 'DeeNew'])
  await userEvent.click(within(table).getByRole('button', { name: 'Sort by client' }))
  expect(names()).toEqual(['DeeNew', 'Corner StoreNew', 'Acme'])
  await userEvent.type(screen.getByRole('searchbox', { name: 'Find a client' }), 'corn')
  expect(names()).toEqual(['Corner StoreNew'])
})

test('clients who stopped ordering are named', () => {
  show()
  expect(screen.getByText('1 client ordered in the 3 months before and not since')).toBeInTheDocument()
  expect(screen.getByText('8 boxes then')).toBeInTheDocument()
})

test('a client who stopped ordering is named the way every other view names it', () => {
  // Bright is spelt "BRIGHT" once in the period before and "Bright" twice over the history
  state.data = { ...DATA, orders: [...DATA.orders.filter((o) => o.customer !== 'Bright'),
    order('BRIGHT', '2026-06-20', [line('urine', '750ml', 2)]), order('Bright', '2026-07-01', [line('urine', '750ml', 8)]), order('Bright', '2026-02-01', [line('urine', '750ml', 1)])] }
  show()
  const lapsed = screen.getByText('1 client ordered in the 3 months before and not since').closest('details')!
  expect(within(lapsed).getByRole('button', { name: /^Bright\./ })).toBeInTheDocument()
  expect(within(lapsed).queryByRole('button', { name: /^BRIGHT\./ })).toBeNull()
  expect(lapsed).toHaveTextContent('10 boxes then')
})

test('twelve months reaches back to the first order and makes no comparison', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: '12 months' }))
  // twelve months back is 24 Nov 2025; the range shown is the part with records in it
  expect(address()).toBe('/sales?period=12m')
  expect(screen.getByText(/^13 Jan 2026 to 23 Nov 2026\. No earlier period to compare: records start 13 Jan 2026\./)).toBeInTheDocument()
  expect(screen.getByText('7 orders and 51 boxes in this range.')).toBeInTheDocument()
  expect(figure('Orders placed')).toHaveTextContent('7No earlier period to compare')
  expect(figure('Active clients')).not.toHaveTextContent(/first time/)
  expect(screen.queryByRole('list', { name: /biggest changes/i })).toBeNull()
})

test('an empty range says so and offers the whole history', async () => {
  show()
  await userEvent.selectOptions(screen.getByLabelText('Product'), 'Neutral Floor Wash')
  await userEvent.selectOptions(screen.getByLabelText('Size'), '750ml')
  expect(screen.getByText('No orders were placed in this range.')).toBeInTheDocument()
  expect(screen.getByText('No orders in this range')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Show 12 months, all products' }))
  expect(screen.getByRole('button', { name: '12 months' })).toHaveAttribute('aria-pressed', 'true')
  expect(figure('Orders placed')).toHaveTextContent('7')
})

test('shows a spinner while the history loads', () => {
  state.data = undefined; state.isLoading = true
  show()
  expect(screen.getByRole('status')).toHaveTextContent('Loading sales')
  expect(screen.queryByRole('group', { name: 'Orders placed' })).toBeNull()
})

test('a failed load explains itself and can be retried', async () => {
  state.data = undefined; state.error = new Error('network')
  show()
  expect(screen.getByRole('alert')).toHaveTextContent('Sales figures could not be loaded')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(refetch).toHaveBeenCalled()
})

test('says so when there are no orders at all', () => {
  state.data = { ...DATA, orders: [] }
  show()
  expect(screen.getByText('No orders on record yet')).toBeInTheDocument()
})

// ---- variant D: sections, clients, orders ----

test('the page has three sections and links that jump to them', () => {
  show()
  const nav = screen.getByRole('navigation', { name: 'Sections of this page' })
  expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Overview', '#sales-overview'], ['Clients', '#sales-clients'], ['Orders', '#sales-orders'],
  ])
  for (const name of ['Overview', 'Clients', 'Orders']) {
    expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
  }
  expect(document.getElementById('sales-clients')).toContainElement(screen.getByRole('heading', { level: 2, name: 'Clients' }))
})

test('the headline adds a sentence about the client that moved most', async () => {
  show()
  // Acme +8 and Bright −8 tie; the larger client now is named
  expect(screen.getByText('Acme ordered 8 more boxes than in the 3 months before (12 then, 20 now).')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '12 months' }))
  expect(screen.queryByText(/more boxes than in/)).toBeNull()
  expect(screen.queryByText(/ordered for the first time\.$/)).toBeNull()
})

test('concentration says how much rides on the top clients', () => {
  show()
  const conc = panel('Concentration')
  expect(within(conc).getByRole('heading', { name: '3 clients ordered all 30 boxes' })).toBeInTheDocument()
  expect(conc).toHaveTextContent('Of the 30 boxes ordered: the top 3 clients ordered 100%.')
  expect(within(conc).getByRole('img')).toHaveAccessibleName('One bar split by share of boxes: Top 3 clients 100%.')
  expect(conc).toHaveTextContent('3 of 3 clients in this range counted.')
})

test('who changed lists each client before and now, biggest rise first', () => {
  show()
  const changed = panel('Who changed')
  expect(within(changed).getByRole('heading', { name: 'Acme rose most (+8 boxes); Bright fell most (−8)' })).toBeInTheDocument()
  const rows = within(changed).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
  expect(rows).toEqual([['Acme', '12', '20', '8'], ['Corner Store', '0', '7', '7'], ['Dee', '0', '3', '3'], ['Bright', '8', '0', '-8']])
  expect(changed).toHaveTextContent('4 of 4 clients whose boxes changed are shown')
})

test('clicking a client in a chart chooses it everywhere, and it can be cleared', async () => {
  show()
  expect(within(pane()).getByRole('heading', { name: 'No client chosen' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Chosen client' })).toBeNull()

  await userEvent.click(mark(panel('Who changed'), 'rect[data-client="acme"]'))
  expect(within(pane()).getByRole('heading', { name: 'Acme' })).toBeInTheDocument()
  expect(pane()).toHaveTextContent('2 orders and 20 boxes in this range.')
  // every view names the choice
  expect(within(panel('Concentration')).getByRole('heading', { name: '3 clients ordered all 30 boxes; Acme ordered 67%' })).toBeInTheDocument()
  expect(within(panel('Ordering rhythm')).getByRole('heading', { name: 'Acme ordered in 2 of 14 seven-day blocks' })).toBeInTheDocument()
  expect(within(panel('Order pattern')).getByRole('heading', { name: /; Acme placed 2 orders of 10\.0 boxes$/ })).toBeInTheDocument()
  expect(within(panel('Order list')).getByRole('heading', { name: '2 orders from Acme in this range' })).toBeInTheDocument()
  expect(panel('Who changed')).toHaveTextContent('Acme: 12 boxes in the 3 months before, 20 now (+8)')
  // and marks it: the row in the client table, the chip, the bar that leads to the pane
  expect(within(screen.getByRole('table', { name: 'Clients in this range' })).getByText('Acme').closest('tr')).toHaveAttribute('data-selected')
  const bar = screen.getByRole('region', { name: 'Chosen client' })
  expect(bar).toHaveTextContent('Chosen: Acme')
  expect(within(bar).getByRole('button', { name: 'See details' })).toBeInTheDocument()

  await userEvent.click(within(pane()).getByRole('button', { name: 'Clear' }))
  expect(within(pane()).getByRole('heading', { name: 'No client chosen' })).toBeInTheDocument()
  expect(within(panel('Order list')).getByRole('heading', { name: '4 orders placed in this range' })).toBeInTheDocument()
})

test('a client can be chosen from the keyboard alone', async () => {
  show()
  screen.getByRole('group', { name: /Clients whose boxes changed most/ }).focus()
  await userEvent.keyboard('{ArrowDown}{ArrowDown}')
  expect(screen.getByLabelText('selected change')).toHaveTextContent('Corner Store: 0 boxes in the 3 months before, 7 now (+7)')
  await userEvent.keyboard('{Enter}')
  expect(within(pane()).getByRole('heading', { name: 'Corner Store' })).toBeInTheDocument()

  screen.getByRole('group', { name: /Order pattern by client/ }).focus()
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByLabelText('selected client point')).toHaveTextContent('Acme: 2 orders, 10.0 boxes per order (20 boxes in all)')
  await userEvent.keyboard(' ')
  expect(within(pane()).getByRole('heading', { name: 'Acme' })).toBeInTheDocument()

  screen.getByRole('group', { name: /Ordering rhythm/ }).focus()
  await userEvent.keyboard('{ArrowDown}{ArrowDown}')
  expect(screen.getByLabelText('selected cell')).toHaveTextContent('Corner Store, 17 Nov – 23 Nov: no order')
  await userEvent.keyboard('{Enter}')
  expect(within(pane()).getByRole('heading', { name: 'Corner Store' })).toBeInTheDocument()
})

test('the detail pane says what one client orders and how that changed', async () => {
  show()
  await userEvent.click(within(screen.getByRole('table', { name: 'Clients in this range' })).getByRole('button', { name: /^Acme\./ }))
  const p = pane()
  expect(p).toHaveTextContent('Orders2▲up 100% from 1')
  expect(p).toHaveTextContent('Boxes20▲up 67% from 12')
  expect(p).toHaveTextContent('First order on record13 Jan 2026')
  // gaps of 148, 83 and 35 days: the middle one
  expect(p).toHaveTextContent('Usual gap between orders83 days')
  expect(p).toHaveTextContent('Last order48 days ago6 Oct 2026')
  const basket = within(within(p).getByRole('list', { name: 'This client’s boxes by product' })).getAllByRole('listitem')
  expect(basket.map((li) => li.textContent)).toEqual(['Neutral Floor Wash1680%', 'Odour Neutraliser420%'])
  expect(p).toHaveTextContent('Sizes: 750ml 20%, 5L 80%.')
  expect(p).toHaveTextContent('Ordered in this range, not in the 3 months beforeOdour Neutraliser')
  expect(within(p).getByRole('img', { name: /^Timeline of 2 orders/ })).toHaveAccessibleName(
    'Timeline of 2 orders from 24 Aug 2026 to 23 Nov 2026. Most in a day: 10 boxes on 1 Sept 2026.'.replace('Sept', new Date('2026-09-01').toLocaleDateString('en-GB', { month: 'short' })))
})

test('two orders on one day are stacked on the timeline, not drawn one behind the other', async () => {
  state.data = { ...DATA, orders: [...DATA.orders, order('Acme', '2026-10-06', [line('floor', '5L', 30)])] }
  show()
  await userEvent.click(within(screen.getByRole('table', { name: 'Clients in this range' })).getByRole('button', { name: /^Acme\./ }))
  const timeline = within(pane()).getByRole('img', { name: /^Timeline of 3 orders/ })
  expect(timeline).toHaveAccessibleName(/Most in a day: 40 boxes in 2 orders on 6 Oct 2026\.$/)
  // one mark per order: 1 Sept, and two on 6 Oct at the same x
  const marks = [...timeline.querySelectorAll('line[data-order]')] as SVGLineElement[]
  expect(marks).toHaveLength(3)
  const [sept, lower, upper] = marks
  expect(upper.getAttribute('x1')).toBe(lower.getAttribute('x1'))
  // the second starts where the first ends, less a hairline, and the stack is as tall as the day's 40 boxes
  const n = (el: Element, a: string) => Number(el.getAttribute(a))
  expect(n(upper, 'y1')).toBeCloseTo(n(lower, 'y2') - 1, 5)
  // 1 Sept is a single order of 10 boxes: that gives the scale
  const baseline = n(lower, 'y1'), perBox = (n(sept, 'y1') - n(sept, 'y2')) / 10
  expect(baseline - n(upper, 'y2')).toBeCloseTo(40 * perBox, 5)
  expect(timeline).toHaveTextContent('Boxes on each order, same-day orders stacked')
  expect(timeline.querySelectorAll('rect title')[1].textContent).toMatch(/^6 Oct 2026: 40 boxes in 2 orders \((10, 30|30, 10)\)$/)
})

test('the rhythm heat map reads over time and by product, cell by cell', async () => {
  show()
  const rhythm = panel('Ordering rhythm')
  expect(within(rhythm).getByRole('heading', { name: '0 of the top 3 clients ordered in more than half of the 14 seven-day blocks' })).toBeInTheDocument()
  expect(mark(rhythm, 'rect[data-cell="acme|2026-10-06"] title')).toHaveTextContent('Acme, 6 Oct – 12 Oct: 10 boxes in 1 order')
  expect(mark(rhythm, 'rect[data-cell="dee|2026-10-06"] title')).toHaveTextContent('Dee, 6 Oct – 12 Oct: no order')
  expect(rhythm).toHaveTextContent('3 of 3 clients in this range shown: the largest by boxes.')
  // the same figures as a table, for a screen reader
  expect(within(rhythm).getByRole('rowheader', { name: 'Acme' }).closest('tr')).toHaveTextContent(/^Acme0010000010000000$/)

  await userEvent.click(within(rhythm).getByRole('button', { name: 'By product' }))
  expect(within(rhythm).getByRole('heading', { name: 'Neutral Floor Wash is the biggest line for 2 of the top 3 clients' })).toBeInTheDocument()
  expect(mark(rhythm, 'rect[data-cell="acme|floor"] title')).toHaveTextContent('Acme, Neutral Floor Wash: 80% of their boxes (16 of 20)')
  expect(mark(rhythm, 'rect[data-cell="dee|urine"] title')).toHaveTextContent('Dee, Odour Neutraliser: none ordered')
  expect(within(rhythm).getByLabelText('Key')).toHaveTextContent('Share of the client’s boxes:noneunder 10%10–24%25–49%50% or more')

  // a cell chooses its client and is read out
  await userEvent.click(mark(rhythm, 'rect[data-cell="dee|floor"]'))
  expect(screen.getByLabelText('selected cell')).toHaveTextContent('Dee, Neutral Floor Wash: 100% of their boxes (3 of 3)')
  expect(within(rhythm).getByRole('heading', { name: "100% of Dee's boxes are Neutral Floor Wash" })).toBeInTheDocument()

  await userEvent.click(within(rhythm).getByRole('button', { name: 'Most overdue first' }))
  expect(rhythm).toHaveTextContent('the most overdue first (whole history, as of today)')
})

test('a by-product cell is shaded in the class its printed percentage belongs to', async () => {
  // Edge buys 49 floor and 16 urine: 16 of 65 is 24.6%, which the page prints as 25%
  state.data = { ...DATA, orders: [...DATA.orders, order('Edge', '2026-11-03', [line('floor', '5L', 49), line('urine', '750ml', 16)])] }
  show()
  const rhythm = panel('Ordering rhythm')
  await userEvent.click(within(rhythm).getByRole('button', { name: 'By product' }))
  const cell = mark(rhythm, 'rect[data-cell="edge|urine"]')
  expect(cell.querySelector('title')).toHaveTextContent('Edge, Odour Neutraliser: 25% of their boxes (16 of 65)')
  // the key reads "25–49%" for the third step, so that is the step the cell is drawn in
  expect(cell.parentElement!.firstElementChild).toHaveAttribute('fill', 'var(--sales-heat-3)')
})

test('the order pattern plots every client and names the typical one', async () => {
  show()
  const pattern = panel('Order pattern')
  expect(within(pattern).getByRole('heading', { name: 'The typical client placed 1 order of about 7 boxes' })).toBeInTheDocument()
  expect(pattern.querySelectorAll('circle[data-client]')).toHaveLength(3)
  await userEvent.click(mark(pattern, 'circle[data-client="dee"]'))
  expect(within(pane()).getByRole('heading', { name: 'Dee' })).toBeInTheDocument()
  expect(screen.getByLabelText('selected client point')).toHaveTextContent('Dee: 1 order, 3.0 boxes per order (3 boxes in all)')
})

test('due a reorder lists clients past their own usual gap, whatever the range', async () => {
  // Lost Co ordered weekly in February and has not been seen for 281 days
  state.data = { ...DATA, orders: [...DATA.orders, ...['2026-02-01', '2026-02-08', '2026-02-15'].map((d, i) => order('Lost Co', d, [line('floor', '5L', 2 + i)]))] }
  show()
  await userEvent.click(screen.getByRole('button', { name: '1 month' }))
  const due = panel('Due a reorder')
  expect(within(due).getByRole('heading', { name: '1 client is overdue; Lost Co last ordered 281 days ago against a usual 7' })).toBeInTheDocument()
  expect(due).toHaveTextContent('the date, product and size filters do not apply')
  const row = within(within(due).getByRole('table', { name: 'Clients due a reorder' })).getAllByRole('row')[1]
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Lost Colast 15 Feb', '7 days', '281 days40 times usual', '15 Feb 2026', '3'])
  expect(due).toHaveTextContent('1 of the 2 clients with 3 or more orders is overdue.')

  await userEvent.click(within(row).getByRole('button', { name: /^Lost Co\./ }))
  expect(within(pane()).getByRole('heading', { name: 'Lost Co' })).toBeInTheDocument()
  expect(pane()).toHaveTextContent('No orders in this range.')
  expect(pane()).toHaveTextContent('Usual gap between orders7 days')
})

test('with nobody overdue the section says so instead of showing an empty table', () => {
  show()
  const due = panel('Due a reorder')
  expect(within(due).getByRole('heading', { name: 'No client is past its usual gap between orders' })).toBeInTheDocument()
  expect(due).toHaveTextContent('Nobody with 3 or more orders is past 1.5 times their usual gap today.')
  expect(within(due).queryByRole('table')).toBeNull()
})

test('invoice numbers sort as numbers, whatever their padding', async () => {
  const invoiced = (invoice: string | null, day: string): SalesOrder => ({ ...order('Acme', day, [line('floor', '5L', 1)]), invoice })
  state.data = { ...DATA, orders: [invoiced('00009328', '2026-11-02'), invoiced('9329', '2026-11-03'), invoiced('123', '2026-11-04'), invoiced('1', '2026-11-05'), invoiced('00005298', '2026-11-06')] }
  show()
  const table = within(panel('Order list')).getByRole('table', { name: 'Orders in this range' })
  const invoices = () => within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[2].textContent)
  await userEvent.click(within(table).getByRole('button', { name: 'Sort by invoice' }))
  expect(invoices()).toEqual(['1', '123', '00005298', '00009328', '9329'])
  await userEvent.click(within(table).getByRole('button', { name: 'Sort by invoice' }))
  expect(invoices()).toEqual(['9329', '00009328', '00005298', '123', '1'])
})

test('the client table says its last-order date is the last one in the range', async () => {
  show('/sales?from=2026-08-24&to=2026-10-31')
  const table = screen.getByRole('table', { name: 'Clients in this range' })
  expect(within(table).getByRole('button', { name: 'Sort by last in range' })).toBeInTheDocument()
  // Acme's last order in this range is 6 Oct; nothing here claims it is Acme's last order of all
  expect(within(within(table).getByText('Acme').closest('tr')!).getAllByRole('cell').at(-1)).toHaveTextContent('6 Oct')
})

test('the orders table lists the range, sorts, searches and downloads what it shows', async () => {
  show()
  const orders = panel('Order list')
  const table = within(orders).getByRole('table', { name: 'Orders in this range' })
  const rows = () => within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
  expect(rows()).toEqual([
    ['20 Nov', 'DeeWrapped', '–', 'Wrapped', '1', '3', '–'],
    ['2 Nov', 'Corner StoreSent', '–', 'Sent', '2', '7', '40'],
    ['6 Oct', 'AcmeSent', '–', 'Sent', '2', '10', '–'],
    [expect.stringMatching(/^1 Sep/), 'AcmeSent', '–', 'Sent', '1', '10', '–'],
  ])
  await userEvent.click(within(table).getByRole('button', { name: 'Sort by boxes' }))
  expect(rows().map((r) => r[5])).toEqual(['10', '10', '7', '3'])
  await userEvent.type(within(orders).getByRole('searchbox', { name: 'Find a client or invoice' }), 'corner')
  expect(rows().map((r) => r[1])).toEqual(['Corner StoreSent'])

  await userEvent.click(within(orders).getByRole('button', { name: 'Download CSV' }))
  expect(downloadCsv).toHaveBeenCalledWith('sales-orders_2026-08-24_2026-11-23.csv',
    'Placed,Client,Invoice,Status,Lines,Boxes,Empties\r\n2026-11-02,Corner Store,,Sent,2,7,40')
})

test('with a client chosen the orders table shows only theirs, and gives the rest back in one click', async () => {
  show()
  const orders = panel('Order list')
  await userEvent.click(within(orders).getAllByRole('button', { name: /^Acme\./ })[0])
  expect(within(orders).getByRole('heading', { name: '2 orders from Acme in this range' })).toBeInTheDocument()
  expect(orders).toHaveTextContent('Showing 2 of 4 orders: only this client’s.')
  expect(within(orders).getAllByRole('row')).toHaveLength(3)
  await userEvent.click(within(orders).getByRole('button', { name: 'Show every client’s orders' }))
  expect(within(orders).getAllByRole('row')).toHaveLength(5)
  expect(within(pane()).getByRole('heading', { name: 'No client chosen' })).toBeInTheDocument()
})

test('a product filter is named in every client title and count', async () => {
  show()
  await userEvent.selectOptions(screen.getByLabelText('Product'), 'Odour Neutraliser')
  expect(within(panel('Concentration')).getByRole('heading', { name: '2 clients ordered all 11 boxes, Odour Neutraliser only' })).toBeInTheDocument()
  expect(panel('Concentration')).toHaveTextContent('2 of 3 clients in this range counted. Only Odour Neutraliser is counted.')
  expect(within(panel('Who changed')).getByRole('heading', { name: 'Corner Store rose most (+7 boxes); Bright fell most (−8), Odour Neutraliser only' })).toBeInTheDocument()
  expect(within(panel('Order pattern')).getByRole('heading', { name: /, Odour Neutraliser only$/ })).toBeInTheDocument()
  expect(within(panel('Order list')).getByRole('heading', { name: '2 orders placed in this range, Odour Neutraliser only' })).toBeInTheDocument()
  await userEvent.click(within(screen.getByRole('table', { name: 'Clients in this range' })).getByRole('button', { name: /^Acme\./ }))
  expect(within(pane()).getByRole('heading', { name: 'Acme, Odour Neutraliser only' })).toBeInTheDocument()
  expect(pane()).toHaveTextContent('1 order and 4 boxes in this range.')
})

test('under a filter the page says what counts, and an order of empty bottles alone is not counted', async () => {
  // Bottle Co orders 750ml empties and nothing else; Dee adds empties to a real 750ml order
  state.data = {
    ...DATA, orders: [...DATA.orders,
      order('Bottle Co', '2026-11-04', [line('urine', '750ml', 24, true), line('floor', '5L', 2)]),
      order('Dee', '2026-11-05', [line('urine', '750ml', 1), line('urine', '750ml', 6, true)]),
    ],
  }
  show()
  expect(screen.queryByText(/is counted: an order counts/)).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Size'), '750ml')
  expect(screen.getByText(/Only 750ml is counted: an order counts if it holds boxes of it, and only those boxes are counted\./)).toBeInTheDocument()
  // Acme 4, Corner Store 7 and Dee 1; Bottle Co's order holds no 750ml boxes
  expect(figure('Orders placed')).toHaveTextContent(/^Orders placed3/)
  expect(figure('Boxes ordered')).toHaveTextContent(/^Boxes ordered12/)
  expect(figure('Active clients')).toHaveTextContent(/^Active clients3/)
  const names = within(screen.getByRole('table', { name: 'Clients in this range' })).getAllByRole('row').slice(1).map((r) => r.querySelector('td')!.textContent)
  expect(names).not.toContain('Bottle CoNew')
  expect(within(panel('Order list')).getByRole('heading', { name: '3 orders placed in this range, 750ml only' })).toBeInTheDocument()
  // the empties on a counted order are still listed beside its boxes
  const dee = within(screen.getByRole('table', { name: 'Orders in this range' })).getAllByRole('row').find((r) => /^5 Nov/.test(r.textContent ?? ''))!
  expect(within(dee).getAllByRole('cell').slice(4).map((c) => c.textContent)).toEqual(['2', '1', '6'])
  await userEvent.selectOptions(screen.getByLabelText('Product'), 'Odour Neutraliser')
  expect(screen.getByText(/Only Odour Neutraliser in 750ml is counted:/)).toBeInTheDocument()
})

test('boxes per order says which period has no orders, not that there is no earlier period', async () => {
  // Bright bought Odour Neutraliser in 750ml before (8 boxes in 1 order); nobody bought floor in 750ml in either period
  show()
  await userEvent.selectOptions(screen.getByLabelText('Size'), '20L')
  // 20L: Dee's 3 boxes now, nothing in the three months before
  expect(figure('Boxes per order')).toHaveTextContent('3.0No orders before')
  expect(figure('Boxes per order')).not.toHaveTextContent('No earlier period to compare')
  await userEvent.click(screen.getByRole('button', { name: '1 month' }))
  await userEvent.selectOptions(screen.getByLabelText('Size'), '5L')
  // 5L in the last month: none now; Acme's 6 boxes on 6 Oct are the month before
  expect(figure('Boxes per order')).toHaveTextContent('–No orders now; 6.0 before')
  await userEvent.click(screen.getByRole('button', { name: '12 months' }))
  expect(figure('Boxes per order')).toHaveTextContent('No earlier period to compare')
})

test('with no earlier period, who changed is left out rather than drawn against nothing', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: '12 months' }))
  expect(screen.queryByRole('region', { name: 'Who changed' })).toBeNull()
  expect(within(panel('Concentration')).getByRole('heading', { name: '4 clients ordered all 51 boxes' })).toBeInTheDocument()
  // twelve months is drawn by month, the same grain as the trend: January to November is eleven
  expect(within(panel('Ordering rhythm')).getByRole('heading', { name: /of the 11 calendar months$/ })).toBeInTheDocument()
})

test('an empty range leaves the client charts with a sentence, not a blank box', async () => {
  show()
  await userEvent.selectOptions(screen.getByLabelText('Product'), 'Neutral Floor Wash')
  await userEvent.selectOptions(screen.getByLabelText('Size'), '750ml')
  expect(screen.getByText(/No client ordered Neutral Floor Wash in 750ml in this range, so there is nothing to draw: 0 of 3 clients shown\./)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Order pattern' })).toBeNull()
  expect(within(panel('Order list')).getByRole('heading', { name: '0 orders placed in this range, Neutral Floor Wash in 750ml only' })).toBeInTheDocument()
  expect(panel('Order list')).toHaveTextContent('Nothing to list')
})

test('a client in the not-since list can be chosen too', async () => {
  show()
  await userEvent.click(screen.getByText('1 client ordered in the 3 months before and not since'))
  await userEvent.click(within(panel('Client list')).getByRole('button', { name: /^Bright\./ }))
  expect(within(pane()).getByRole('heading', { name: 'Bright' })).toBeInTheDocument()
  expect(pane()).toHaveTextContent('Ordered in the 3 months before, not in this rangeOdour Neutraliser')
  expect(within(panel('Who changed')).getByRole('heading', { name: 'Acme rose most (+8 boxes); Bright fell most (−8)' })).toBeInTheDocument()
})
