import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { __resetRealtime } from '../lib/realtime'
import type { StoredConsignment } from '../lib/freightSync'
import { FreightSyncPanel } from './FreightSyncPanel'
import { FreightPage } from './FreightPage'
import { OrdersPage } from './OrdersPage'

// ---- the database, as the panel sees it ----------------------------------------------------
//
// The panel reads through the real useFreightSync, so a dismiss or an attach
// only takes a row away once the database says so and the read comes back.

type Run = { started_at: string; ok: boolean | null }
const db = vi.hoisted(() => ({
  consignments: [] as StoredConsignment[],
  lastRun: null as Run | null,
  lastGoodRun: null as string | null,
  read: 'ok' as 'ok' | 'fails' | 'hangs',
}))
const rpcMock = vi.hoisted(() => vi.fn())

vi.mock('../lib/supabase', () => {
  const channel: Record<string, unknown> = {}
  channel.on = () => channel
  channel.subscribe = () => channel
  type Op = [string, unknown[]]
  function answer(table: string, ops: Op[]) {
    if (table === 'freight_consignments') {
      if (db.read === 'fails') return { data: null, error: new Error('read failed') }
      return { data: db.consignments.map((c) => ({ ...c, created_at_carrier: c.created_at, freight_consignment_links: [] })), error: null }
    }
    if (table === 'freight_sync_runs') {
      if (ops.some(([m, a]) => m === 'eq' && a[0] === 'ok')) return { data: db.lastGoodRun ? [{ started_at: db.lastGoodRun }] : [], error: null }
      return { data: db.lastRun ? [db.lastRun] : [], error: null }
    }
    return { data: [], error: null }
  }
  function builder(table: string) {
    const ops: Op[] = []
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'or', 'gte', 'order', 'limit']) b[m] = (...a: unknown[]) => { ops.push([m, a]); return b }
    b.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
      db.read === 'hangs' && table === 'freight_consignments' ? new Promise(() => {}) : Promise.resolve(answer(table, ops)).then(ok, fail)
    return b
  }
  return {
    supabase: {
      from: (t: string) => builder(t),
      rpc: (...a: unknown[]) => rpcMock(...a),
      channel: () => channel,
      removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok-1' } } }) },
    },
  }
})
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 1, wrapped: 2, booked: 1 } }),
  useOrders: (status: string) => ({ data: [...ORDERS, ...more.orders].filter((o) => o.status === status), isLoading: false }),
}))

// ---- fixtures ------------------------------------------------------------------------------

// Tuesday 24 November 2026, 2:40pm in Melbourne (AEDT, UTC+11).
const NOW = new Date('2026-11-24T03:40:00Z')
const MIN = 60_000
const DAY = 24 * 60 * MIN

const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
function order(id: string, customer_name: string, invoice_number: string | null, status: string, weight_kg: number) {
  return { id, customer_name, invoice_number, notes: null, created_at: '2026-11-20T00:00:00Z', status, allocate_on: true, weight_kg,
    freight: null, ship_to: null, purchase_order: null, lines: [line] }
}
// Orders a single test adds to the open ones.
const more = { orders: [] as ReturnType<typeof order>[] }
const ORDERS = [
  order('i1', 'Inprogress Co', '9001', 'in_progress', 0),
  // 170 kg of goods and a pallet: expected 190 kg, as Cloverfield' consignment weighs.
  order('w1', 'Cloverfield Cleaning Supplies', '9337', 'wrapped', 170),
  order('w2', 'Lantern Bay Motel', '7731', 'wrapped', 600),
  order('b1', 'Vale Street Distributors', '9410', 'booked', 280),
]

const consignment = (over: Partial<StoredConsignment>): StoredConsignment => ({
  carrier: 'broker1', carrier_id: 70011354, number: 'MS70011354', carrier_consignment_id: null,
  ref1: 'Cloverfield Contract Cleaning', ref2: 'Priya 20/11', ref3: '',
  to_name: 'CLOVERFIELD CONTRACT CLEANING', to_suburb: 'ELIZABETH PARK', to_postcode: '5109', to_state: 'SA',
  created_at: '2026-11-24T00:29:28.293Z', status_id: 3, status_name: 'Manifested', status_at: '2026-11-24T00:30:00Z',
  left_at: null, delayed: false, cancelled: false, delivered: false, pallet_count: 1, weight_kg: 190, pending_ids: [], is_test: false, carrier_name: null,
  state: 'unmatched', decision: { kind: 'unmatched' }, ...over,
})
// Booked 11:29am today, not picked up yet.
const CLOVERFIELD = consignment({})
// Booked 10:48am today and picked up at 2:15pm: attaching it sends the order out.
const VALE_STREET = consignment({
  carrier_id: 70011874, number: 'MS70011874', ref1: 'VALE STREET DISTRIBUTORS', ref2: 'PO-55120', ref3: '',
  to_name: 'VALE STREET DISTRIBUTORS PTY LTD', to_suburb: 'GRANGE', to_postcode: '5033', to_state: 'SA',
  created_at: '2026-11-23T23:48:35.887Z', status_id: 15, status_name: 'Picked Up', left_at: '2026-11-24T03:15:42Z',
  pallet_count: 2, weight_kg: 300,
})
const OLD = consignment({ carrier_id: 1, number: 'MS1', created_at: new Date(NOW.getTime() - 8 * DAY).toISOString() })
const SUGGESTED = consignment({ carrier_id: 2, number: 'MS2', state: 'suggested', decision: null })
const COUNTS = { seen: 4, details: 2, moved: 0, marked: 2, unmatched: 1, already_sent: 1, ignored: 0, refused: 0 }

const at = (c: StoredConsignment) => ({ p_carrier: c.carrier, p_carrier_id: c.carrier_id })
// The database's answer to a dismiss or a confirm: the consignment leaves the not-matched list.
function settle(fn: string, args: { p_carrier_id: number }) {
  const state = fn === 'dismiss_consignment' ? 'dismissed' : 'matched'
  db.consignments = db.consignments.map((c) => (c.carrier_id === args.p_carrier_id ? { ...c, state } : c))
  return Promise.resolve({ data: { ok: true }, error: null })
}

function panel() {
  return render(<QueryClientProvider client={queryClient}><FreightSyncPanel /></QueryClientProvider>)
}
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const rowOf = async (number: string) => (await screen.findByText(new RegExp(number))).closest('li') as HTMLElement

queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })

beforeEach(() => {
  queryClient.clear()
  __resetRealtime()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
  Object.assign(db, {
    consignments: [CLOVERFIELD, VALE_STREET, OLD, SUGGESTED],
    lastRun: { started_at: '2026-11-24T03:35:00Z', ok: true }, lastGoodRun: '2026-11-24T03:35:00Z', read: 'ok',
  })
  rpcMock.mockReset().mockImplementation(settle)
  more.orders = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// ---- the brief -----------------------------------------------------------------------------

describe('FreightSyncPanel', () => {
  it('shows when Freight broker 1 was last checked, and a warning when it is stale', async () => {
    const { unmount } = panel()
    expect(await screen.findByText('Freight broker 1 last checked 2:35pm')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Warning' })).toBeNull()
    unmount()
    queryClient.clear()

    // The 2:35pm run failed and the last good one was at 1:55pm, 45 minutes ago in business hours.
    db.lastRun = { started_at: '2026-11-24T03:35:00Z', ok: false }
    db.lastGoodRun = '2026-11-24T02:55:00Z'
    panel()
    expect(await screen.findByText('Freight broker 1 not checked successfully since 1:55pm')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Warning' })).toBeInTheDocument()
  })

  it('Check now calls the sync and is disabled while it runs', async () => {
    let finish!: (r: unknown) => void
    const fetchMock = vi.fn(() => new Promise((ok) => { finish = ok }))
    vi.stubGlobal('fetch', fetchMock)
    panel()
    const check = button('Check now')
    await userEvent.click(check)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls[0]).toEqual(['https://p.example/functions/v1/freight-sync', expect.objectContaining({ method: 'POST' })])
    expect(check).toBeDisabled()
    // A second press while it runs starts nothing.
    await userEvent.click(check)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    finish(reply(200, { status: 'done', counts: COUNTS }))
    await waitFor(() => expect(screen.getByRole('status'))
      .toHaveTextContent('Checked: 4 read from Freight broker 1 · 0 booked or sent out · 2 to check · 1 not matched'))
    expect(check).toBeEnabled()
  })

  it('lists unmatched consignments with receiver, suburb, references, pallets, weight and status', async () => {
    panel()
    expect(await screen.findByRole('heading', { name: 'In Freight broker 1, not matched' })).toBeInTheDocument()
    const list = await screen.findByRole('list', { name: 'In Freight broker 1, not matched' })
    // The last 7 days only, unmatched only, newest first.
    const [first, second, ...rest] = within(list).getAllByRole('listitem')
    expect(rest).toHaveLength(0)

    expect(within(first).getByText('CLOVERFIELD CONTRACT CLEANING')).toBeInTheDocument()
    expect(within(first).getByText('Elizabeth Park SA · 1 pallet 190 kg')).toBeInTheDocument()
    expect(within(first).getByText('Refs: Cloverfield Contract Cleaning · Priya 20/11')).toBeInTheDocument()
    expect(within(first).getByText('Manifested')).toBeInTheDocument()
    expect(within(first).getByText('MS70011354 · booked 24 Nov 11:29am')).toBeInTheDocument()

    expect(within(second).getByText('VALE STREET DISTRIBUTORS PTY LTD')).toBeInTheDocument()
    expect(within(second).getByText('Grange SA · 2 pallets 300 kg')).toBeInTheDocument()
    expect(within(second).getByText('Refs: VALE STREET DISTRIBUTORS · PO-55120')).toBeInTheDocument()
    expect(within(second).getByText('Picked Up')).toBeInTheDocument()
    expect(within(second).getByText('MS70011874 · booked 24 Nov 10:48am')).toBeInTheDocument()

    expect(screen.queryByText(/MS1\b/)).toBeNull()
    expect(screen.queryByText(/MS2\b/)).toBeNull()
  })

  it('attaching one to an order confirms it', async () => {
    panel()
    const row = await rowOf('MS70011354')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach to an order' }))
    await userEvent.selectOptions(within(row).getByRole('combobox', { name: 'Order' }), 'w1')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...at(CLOVERFIELD), p_orders: ['w1'] }))
    expect(rpcMock).toHaveBeenCalledTimes(1)
    // Not picked up yet, so it only books: nothing to ask.
    expect(screen.queryByRole('dialog')).toBeNull()
    // Matched now, so it leaves the list.
    await waitFor(() => expect(screen.queryByText(/MS70011354/)).toBeNull())
  })

  it('dismissing one removes it', async () => {
    panel()
    const row = await rowOf('MS70011354')
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('dismiss_consignment', at(CLOVERFIELD)))
    await waitFor(() => expect(screen.queryByText(/MS70011354/)).toBeNull())
    // Only that one: no question asked, the other stays.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(/MS70011874/)).toBeInTheDocument()
  })

  it('shows nothing under the heading when there is nothing unmatched', async () => {
    db.consignments = [OLD, SUGGESTED]
    panel()
    expect(await screen.findByRole('heading', { name: 'In Freight broker 1, not matched' })).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Attach to an order' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  })

  // ---- beyond the brief ----

  it('turns stale on its own as time passes, and stops its clock when it goes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
    const { unmount } = panel()
    expect(await screen.findByText('Freight broker 1 last checked 2:35pm')).toBeInTheDocument()
    // No refetch: the clock alone takes the last good check past 30 minutes.
    act(() => { vi.advanceTimersByTime(31 * MIN) })
    expect(screen.getByText('Freight broker 1 not checked successfully since 2:35pm')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Warning' })).toBeInTheDocument()
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('says when a run was already going, or why the check failed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, { status: 'busy' })))
    panel()
    await userEvent.click(button('Check now'))
    await waitFor(() => expect(screen.getByRole('status'))
      .toHaveTextContent('A check is already running. Its results will show when it finishes.'))

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(503, { error: 'NOT_CONFIGURED' })))
    await userEvent.click(button('Check now'))
    expect(await screen.findByRole('alert')).toHaveTextContent("Freight broker 1 checking isn't set up yet.")
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('the outcome goes after a few seconds; an error stays until the next check', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(NOW)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, { status: 'done', counts: COUNTS })))
    panel()
    await user.click(button('Check now'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Checked:'))
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(500, { status: 'failed', error: 'SYNC_FAILED' })))
    await user.click(button('Check now'))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't check Freight broker 1. Try again.")
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('the picker lists open orders, likely ones first, named by customer and invoice', async () => {
    panel()
    const row = await rowOf('MS70011354')
    const toggle = within(row).getByRole('button', { name: 'Attach to an order' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const select = within(row).getByRole('combobox', { name: 'Order' })
    // Same customer word first, then the closest weight; Wrapped and Booked, never In progress.
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose an order…', 'Cloverfield Cleaning Supplies #9337', 'Vale Street Distributors #9410', 'Lantern Bay Motel #7731',
    ])
    // 16px or more, so iOS does not zoom the page when it takes focus.
    expect(select).toHaveClass('text-base')
    // Nothing chosen, nothing to attach.
    expect(within(row).getByRole('button', { name: 'Attach' })).toBeDisabled()
  })

  it('two orders the picker would name the same add their status and weight, and the question names the one chosen so', async () => {
    // Two Tanner Group orders with no invoice number yet.
    more.orders = [order('kg1', 'Tanner Group', null, 'wrapped', 152), order('kg2', 'Tanner Group', null, 'booked', 96.5)]
    panel()
    const row = await rowOf('MS70011874')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach to an order' }))
    const select = within(row).getByRole('combobox', { name: 'Order' })
    const options = within(select).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(expect.arrayContaining(['Tanner Group · Wrapped · 152 kg', 'Tanner Group · Booked · 96.5 kg']))
    // The others stay short.
    expect(options).toEqual(expect.arrayContaining(['Cloverfield Cleaning Supplies #9337', 'Lantern Bay Motel #7731']))
    expect(options).toHaveLength(6)

    await userEvent.selectOptions(select, 'kg2')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    expect(screen.getByRole('dialog', { name: 'Send out' })).toHaveTextContent(
      'Freight broker 1 shows MS70011874 picked up 24 Nov 2:15pm, so this sends out Tanner Group · Booked · 96.5 kg. '
      + "This completes the order and can't be undone.")
    expect(rpcMock).not.toHaveBeenCalled()
  })

  it('attaching one the goods have left on asks first, as sending out cannot be undone', async () => {
    panel()
    const row = await rowOf('MS70011874')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach to an order' }))
    await userEvent.selectOptions(within(row).getByRole('combobox', { name: 'Order' }), 'b1')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    expect(rpcMock).not.toHaveBeenCalled()
    const ask = screen.getByRole('dialog', { name: 'Send out' })
    expect(ask).toHaveTextContent(
      'Freight broker 1 shows MS70011874 picked up 24 Nov 2:15pm, so this sends out Vale Street Distributors #9410. '
      + "This completes the order and can't be undone.")
    // The safe answer has the focus; backing out sends nothing and returns to Attach.
    expect(within(ask).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rpcMock).not.toHaveBeenCalled()
    expect(within(row).getByRole('button', { name: 'Attach' })).toHaveFocus()

    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send out' }))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...at(VALE_STREET), p_orders: ['b1'] }))
    expect(rpcMock).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('the buttons are disabled while an answer saves', async () => {
    let answer!: (v: unknown) => void
    rpcMock.mockReturnValueOnce(new Promise((ok) => { answer = ok }))
    panel()
    const row = await rowOf('MS70011354')
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss' }))
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toBeDisabled()
    expect(within(row).getByRole('button', { name: 'Attach to an order' })).toBeDisabled()
    // The other row is untouched.
    expect(within(await rowOf('MS70011874')).getByRole('button', { name: 'Dismiss' })).toBeEnabled()
    answer({ data: { ok: true }, error: null })
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(1))
  })

  it('a refusal or a failure says so on the row, and the buttons work again', async () => {
    rpcMock.mockResolvedValueOnce({ data: { ok: false, error_code: 'BAD_STATE' }, error: null })
    panel()
    const row = await rowOf('MS70011354')
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('It is no longer waiting to be matched.')
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toBeEnabled()

    rpcMock.mockResolvedValueOnce({ data: null, error: new Error('network down') })
    await userEvent.click(within(row).getByRole('button', { name: 'Attach to an order' }))
    await userEvent.selectOptions(within(row).getByRole('combobox', { name: 'Order' }), 'w2')
    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    await waitFor(() => expect(within(row).getByRole('alert')).toHaveTextContent('Something went wrong — try again.'))
    expect(within(row).getByRole('button', { name: 'Attach' })).toBeEnabled()

    rpcMock.mockResolvedValueOnce({ data: { ok: false, error_code: 'BAD_STATE' }, error: null })
    await userEvent.click(within(row).getByRole('button', { name: 'Attach' }))
    await waitFor(() => expect(within(row).getByRole('alert')).toHaveTextContent(
      "Couldn't link it. The order must be wrapped or booked, and the consignment not already matched."))
  })

  it('everything works from the keyboard', async () => {
    panel()
    await rowOf('MS70011354')
    await userEvent.tab()
    expect(button('Check now')).toHaveFocus()
    await userEvent.tab()
    const row = await rowOf('MS70011354')
    expect(within(row).getByRole('button', { name: 'Attach to an order' })).toHaveFocus()
    await userEvent.tab()
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toHaveFocus()
    await userEvent.tab({ shift: true })
    await userEvent.keyboard('{Enter}')
    // Straight into the picker.
    const select = within(row).getByRole('combobox', { name: 'Order' })
    expect(select).toHaveFocus()
    await userEvent.selectOptions(select, 'w1')
    await userEvent.tab()
    expect(within(row).getByRole('button', { name: 'Attach' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...at(CLOVERFIELD), p_orders: ['w1'] }))
  })

  it('when an answered row goes, the keyboard carries on from the heading, not the top of the page', async () => {
    panel()
    const row = await rowOf('MS70011354')
    within(row).getByRole('button', { name: 'Dismiss' }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByText(/MS70011354/)).toBeNull())
    expect(screen.getByRole('heading', { name: 'In Freight broker 1, not matched' })).toHaveFocus()
    await userEvent.tab()
    expect(within(await rowOf('MS70011874')).getByRole('button', { name: 'Attach to an order' })).toHaveFocus()
  })

  it('while the sync is loading, or after it failed, the line says so and the list waits', async () => {
    db.read = 'hangs'
    const { unmount } = panel()
    expect(screen.getByText('Freight broker 1: loading…')).toBeInTheDocument()
    expect(button('Check now')).toBeEnabled()
    expect(screen.queryByRole('heading', { name: 'In Freight broker 1, not matched' })).toBeNull()
    unmount()
    queryClient.clear()

    db.read = 'fails'
    panel()
    expect(await screen.findByText("Couldn't load when Freight broker 1 was last checked")).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Warning' })).toBeInTheDocument()
    expect(button('Check now')).toBeEnabled()
    expect(screen.queryByRole('heading', { name: 'In Freight broker 1, not matched' })).toBeNull()
  })
})

// ---- where it sits -------------------------------------------------------------------------

describe('on the Freight page', () => {
  it('sits above the list on both tabs', async () => {
    render(<MemoryRouter><QueryClientProvider client={queryClient}><FreightPage /></QueryClientProvider></MemoryRouter>)
    const check = button('Check now')
    const wrappedCard = screen.getByText('Cloverfield Cleaning Supplies').closest('.card') as HTMLElement
    expect(check.compareDocumentPosition(wrappedCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await userEvent.click(button(/booked \(1\)/i))
    const card = screen.getByText('Vale Street Distributors').closest('.card') as HTMLElement
    expect(button('Check now').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await screen.findByRole('list', { name: 'In Freight broker 1, not matched' })).toBeInTheDocument()
  })
})

describe('on the Orders page', () => {
  it('is nowhere: it moved to the Freight page', async () => {
    render(<MemoryRouter><QueryClientProvider client={queryClient}><OrdersPage /></QueryClientProvider></MemoryRouter>)
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    await userEvent.click(button(/wrapped \(3\)/i))
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
  })
})
