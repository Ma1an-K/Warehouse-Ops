import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import type { Evidence, OrderMark, StoredConsignment, SyncData } from '../lib/freightSync'
import { ConsignmentMark } from './ConsignmentMark'
import { FreightPage } from './FreightPage'
import { OrdersPage } from './OrdersPage'

// ---- the database and the sync, as the screen sees them ------------------------------------

const rpcMock = vi.hoisted(() => vi.fn())
const sync = vi.hoisted(() => ({ current: { isSuccess: false, data: undefined } as { isSuccess: boolean; data?: unknown } }))

vi.mock('../lib/supabase', () => {
  const channel: Record<string, unknown> = {}
  channel.on = () => channel
  channel.subscribe = () => channel
  const empty = { data: [], error: null }
  const builder: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'or', 'gte', 'order', 'limit']) builder[m] = () => builder
  builder.then = (ok: (v: unknown) => unknown) => Promise.resolve(empty).then(ok)
  return {
    supabase: {
      rpc: (...a: unknown[]) => rpcMock(...a),
      from: () => builder,
      channel: () => channel,
      removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: null } }) },
    },
  }
})
vi.mock('../lib/freightSync', async (orig) => ({
  ...(await orig<typeof import('../lib/freightSync')>()),
  useFreightSync: () => sync.current,
}))
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: [] }) }))
vi.mock('../lib/shipments', async (orig) => ({
  ...(await orig<typeof import('../lib/shipments')>()),
  useOutForDelivery: () => ({ data: [], isLoading: false }),
}))
vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useOrderCounts: () => ({ data: { in_progress: 0, wrapped: 2, booked: 1 } }),
  useOrders: (status: string) => ({
    data: status === 'wrapped' ? [order('w1', 'Cloverfield Cleaning Supplies', '9337', 'wrapped'), order('w2', 'Lantern Bay Motel', '7731', 'wrapped')]
      : status === 'booked' ? [order('b1', 'Vale Street Distributors', '9410', 'booked')] : [],
    isLoading: false,
  }),
}))

// ---- fixtures ------------------------------------------------------------------------------

const line = { product_id: 'p1', product_name: 'Floor', size_code: '5L', qty_needed: 6, qty_allocated: 6, box_weight_kg: 15, is_empty: false }
function order(id: string, customer_name: string, invoice_number: string, status: string) {
  return { id, customer_name, invoice_number, notes: null, created_at: '', status, allocate_on: true, weight_kg: 190,
    freight: null, ship_to: null, purchase_order: null, lines: [line] }
}

// Cloverfield, Elizabeth Park SA, no PO: the spec's card sketch.
const consignment = (over: Partial<StoredConsignment> = {}): StoredConsignment => ({
  carrier: 'broker1', carrier_id: 70011354, number: 'MS70011354', carrier_consignment_id: null,
  ref1: 'Cloverfield Contract Cleaning', ref2: 'Priya 20/11', ref3: '',
  to_name: 'Cloverfield Contract Cleaning', to_suburb: 'ELIZABETH PARK', to_postcode: '5109', to_state: 'SA',
  created_at: '2026-11-24T00:29:28.293Z', status_id: 3, status_name: 'Manifested', status_at: '2026-11-24T00:30:00Z',
  left_at: null, delayed: false, cancelled: false, delivered: false, pallet_count: 1, weight_kg: 190, pending_ids: [], is_test: false, carrier_name: null,
  state: 'suggested', decision: null, ...over,
})
const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  keys: [], weight: 'agrees', expected_kg: 185, actual_kg: 190, pallets: 'unknown', order_pallets: null, consignment_pallets: 1,
  destination: 'unknown', name: 'agrees', ...over,
})
const mark = (over: Partial<OrderMark> = {}): OrderMark => ({
  consignment: consignment(), reason: 'suggest', evidence: evidence(), others: [], linked: false, ...over,
})

const FOUND = 'Found in Freight broker 1: MS70011354, Elizabeth Park SA, 1 pallet 190 kg, booked 24 Nov 11:29am'
// Picked up at 2:15pm Melbourne time (AEDT): confirming now sends the order out.
const LEFT = consignment({ status_id: 15, status_name: 'Picked Up', left_at: '2026-11-24T03:15:42Z' })
const named = (id: string, customer_name: string, invoice_number: string | null, status: 'wrapped' | 'booked', weight_kg: number) =>
  ({ id, customer_name, invoice_number, status, weight_kg })
const ORDERS = [
  named('o1', 'Cloverfield Cleaning Supplies', '9337', 'wrapped', 170),
  named('o2', 'Lantern Bay Motel', '7731', 'wrapped', 600),
]
// Three Tanner Group orders with no invoice number yet.
const KG_ORDERS = [
  ...ORDERS,
  named('kg1', 'Tanner Group', null, 'wrapped', 152),
  named('kg2', 'Tanner Group', null, 'booked', 96.5),
  named('kg3', 'Tanner Group', null, 'wrapped', 40),
]
const AT = { p_carrier: 'broker1', p_carrier_id: 70011354 }

function renderMark(m: OrderMark, orderId = 'o1', orders = ORDERS) {
  return render(<QueryClientProvider client={queryClient}><ConsignmentMark mark={m} orderId={orderId} orders={orders} /></QueryClientProvider>)
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })

beforeEach(() => {
  rpcMock.mockReset().mockResolvedValue({ data: { ok: true }, error: null })
  sync.current = { isSuccess: false, data: undefined }
})

// ---- the mark ------------------------------------------------------------------------------

describe('ConsignmentMark', () => {
  it('a suggestion shows the found line, the evidence and both buttons', () => {
    renderMark(mark())
    expect(screen.getByText(FOUND)).toBeInTheDocument()
    expect(screen.getByText('No PO, weight fits')).toBeInTheDocument()
    expect(button("It's this order")).toBeEnabled()
    expect(button('Not it')).toBeEnabled()
    // Nothing else to choose from, so no list is offered.
    expect(screen.queryByRole('button', { name: 'Or one of these' })).toBeNull()
  })

  it('"It\'s this order" confirms that order (both for a pair)', async () => {
    const { unmount } = renderMark(mark())
    await userEvent.click(button("It's this order"))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1'] }))
    // The goods are still on the floor, so this only books: nothing to ask.
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()

    rpcMock.mockClear()
    renderMark(mark({ pairWith: 'o2', evidence: evidence({ pallets: 'agrees' }) }))
    // The pair is named, so a person knows the tap answers for both orders.
    expect(screen.getByText('One consignment with Lantern Bay Motel #7731')).toBeInTheDocument()
    expect(button("It's this order")).toHaveAccessibleDescription('One consignment with Lantern Bay Motel #7731')
    await userEvent.click(button("It's this order"))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1', 'o2'] }))
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('"Not it" rejects that order', async () => {
    renderMark(mark({ pairWith: 'o2' }))
    await userEvent.click(button('Not it'))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('reject_consignment', { ...AT, p_order: 'o1' }))
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('"Or one of these" lists the other candidates, and picking one confirms it', async () => {
    const unloaded = 'e2b0c1d4-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
    renderMark(mark({ others: [
      { order_ref: 'o2', evidence: evidence({ keys: ['po'], pallets: 'agrees', destination: 'agrees' }) },
      { order_ref: unloaded, evidence: evidence({ weight: 'conflicts', destination: 'conflicts' }) },
    ] }))
    const toggle = button('Or one of these')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /Lantern Bay Motel/ })).toBeNull()

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // Each names its order and says why it was offered; one this page has not loaded falls back to its id.
    const list = screen.getByRole('list', { name: 'Or one of these' })
    const options = within(list).getAllByRole('button')
    expect(options).toHaveLength(2)
    expect(options[0]).toHaveTextContent('Lantern Bay Motel #7731')
    expect(options[0]).toHaveTextContent('PO ✓ · weight ✓ · pallets ✓ · destination ✓')
    expect(options[1]).toHaveTextContent('Order e2b0c1d4')
    // A destination that doesn't agree is left out: the Ship To may be the customer's head office.
    expect(options[1]).toHaveTextContent(/^Order e2b0c1d4No PO, weight doesn't fit$/)

    await userEvent.click(options[0])
    // That other order, not this one.
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o2'] }))
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('an option another order of the mark would share a name with adds its status and weight; the question names it so', async () => {
    // On one Tanner Group order, another Tanner Group order is offered: by name alone the two read the same.
    const { unmount } = renderMark(mark({ consignment: LEFT, others: [
      { order_ref: 'kg2', evidence: evidence() },
      { order_ref: 'o2', evidence: evidence({ weight: 'conflicts' }) },
    ] }), 'kg1', KG_ORDERS)
    await userEvent.click(button('Or one of these'))
    const options = within(screen.getByRole('list', { name: 'Or one of these' })).getAllByRole('button')
    expect(options[0]).toHaveTextContent('Tanner Group · Booked · 96.5 kg')
    // Unique among them, so it stays short.
    expect(options[1]).toHaveTextContent(/^Lantern Bay Motel #7731/)
    await userEvent.click(options[0])
    expect(screen.getByRole('dialog', { name: 'Send out' })).toHaveTextContent(
      "Freight broker 1 shows MS70011354 picked up 24 Nov 2:15pm, so this sends out Tanner Group · Booked · 96.5 kg. This completes the order and can't be undone.")
    expect(rpcMock).not.toHaveBeenCalled()
    unmount()

    // On another customer's order, one Tanner Group order offered stays short: the others are not options here.
    renderMark(mark({ others: [{ order_ref: 'kg2', evidence: evidence() }] }), 'o1', KG_ORDERS)
    await userEvent.click(button('Or one of these'))
    const only = within(screen.getByRole('list', { name: 'Or one of these' })).getAllByRole('button')
    expect(only).toHaveLength(1)
    expect(only[0]).toHaveTextContent(/^Tanner Group(?! ·)/)
  })

  it('a pair of one customer\'s orders is named apart in the question', async () => {
    renderMark(mark({ consignment: LEFT, pairWith: 'kg3' }), 'kg1', KG_ORDERS)
    await userEvent.click(button("It's this order"))
    expect(screen.getByRole('dialog', { name: 'Send out' })).toHaveTextContent(
      'so this sends out Tanner Group · Wrapped · 152 kg and Tanner Group · Wrapped · 40 kg. '
      + "This completes both orders and can't be undone.")
  })

  it('would-move marks say what would happen', () => {
    const { unmount } = renderMark(mark({ reason: 'would_move', action: 'book_and_send', evidence: evidence({ keys: ['po'], pallets: 'agrees' }) }))
    expect(screen.getByText('Would book and send out automatically')).toBeInTheDocument()
    // Which consignment, and why the sync is sure.
    expect(screen.getByText(FOUND)).toBeInTheDocument()
    expect(screen.getByText('PO ✓ · weight ✓ · pallets ✓')).toBeInTheDocument()
    expect(button("It's this order")).toBeEnabled()
    expect(button('Not it')).toBeEnabled()
    unmount()

    renderMark(mark({ reason: 'would_move', action: 'book' }))
    expect(screen.getByText('Would book automatically')).toBeInTheDocument()
    cleanup()

    // A booked order that already holds the consignment: it can be sent out, never rejected (R15).
    renderMark(mark({ reason: 'would_move', action: 'send', linked: true }))
    expect(screen.getByText('Would send out automatically')).toBeInTheDocument()
    expect(button("It's this order")).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Not it' })).toBeNull()
  })

  it('not-wrapped, delayed and cancelled marks show their line and no confirm button', () => {
    const cases: [OrderMark, string, boolean][] = [
      [mark({ reason: 'not_wrapped' }), 'Booked in Freight broker 1 but not wrapped yet', true],
      [mark({ reason: 'delayed', linked: true, consignment: consignment({ delayed: true, state: 'matched' }) }), 'Delayed in Freight broker 1, not picked up yet', false],
      [mark({ reason: 'cancelled', linked: true, consignment: consignment({ cancelled: true, state: 'matched' }) }), 'Freight broker 1 consignment cancelled', false],
    ]
    for (const [m, text, rejectable] of cases) {
      const { unmount } = renderMark(m)
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(screen.getByText(FOUND)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: "It's this order" })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Or one of these' })).toBeNull()
      // A not-wrapped suggestion can still be turned down; a linked order is undone by un-booking instead.
      expect(screen.queryByRole('button', { name: 'Not it' }) != null).toBe(rejectable)
      unmount()
    }

    // A confirmed pair's cancelled mark names the other order, but offers nothing to confirm.
    renderMark(mark({ reason: 'cancelled', linked: true, pairWith: 'o2', consignment: consignment({ cancelled: true, state: 'matched' }) }))
    expect(screen.getByText('One consignment with Lantern Bay Motel #7731')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('the buttons are reachable and usable with the keyboard', async () => {
    const { unmount } = renderMark(mark({ others: [{ order_ref: 'o2', evidence: evidence() }] }))
    await userEvent.tab()
    expect(button("It's this order")).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1'] }))
    unmount()

    rpcMock.mockClear()
    renderMark(mark({ others: [{ order_ref: 'o2', evidence: evidence() }] }))
    await userEvent.tab()
    await userEvent.tab()
    expect(button('Not it')).toHaveFocus()
    await userEvent.tab()
    expect(button('Or one of these')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    expect(button(/Lantern Bay Motel #7731/)).toHaveFocus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o2'] }))
  })

  // ---- when confirming sends the order out ----

  it('when the goods have left, "It\'s this order" asks first, naming the order and the pickup time', async () => {
    renderMark(mark({ consignment: LEFT }))
    await userEvent.click(button("It's this order"))
    expect(rpcMock).not.toHaveBeenCalled()
    const ask = screen.getByRole('dialog', { name: 'Send out' })
    expect(ask).toHaveTextContent(
      "Freight broker 1 shows MS70011354 picked up 24 Nov 2:15pm, so this sends out Cloverfield Cleaning Supplies #9337. "
      + "This completes the order and can't be undone.")

    // Backing out sends nothing.
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rpcMock).not.toHaveBeenCalled()

    await userEvent.click(button("It's this order"))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send out' }))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('the question names both orders of a pair, or the other order picked from the list', async () => {
    const { unmount } = renderMark(mark({ consignment: LEFT, pairWith: 'o2' }))
    await userEvent.click(button("It's this order"))
    expect(screen.getByRole('dialog', { name: 'Send out' })).toHaveTextContent(
      'so this sends out Cloverfield Cleaning Supplies #9337 and Lantern Bay Motel #7731. '
      + "This completes both orders and can't be undone.")
    await userEvent.click(button('Send out'))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1', 'o2'] }))
    unmount()

    rpcMock.mockClear()
    renderMark(mark({ consignment: LEFT, others: [{ order_ref: 'o2', evidence: evidence() }] }))
    await userEvent.click(button('Or one of these'))
    await userEvent.click(button(/Lantern Bay Motel #7731/))
    expect(rpcMock).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Send out' })).toHaveTextContent(
      "Freight broker 1 shows MS70011354 picked up 24 Nov 2:15pm, so this sends out Lantern Bay Motel #7731. This completes the order and can't be undone.")
    await userEvent.click(button('Send out'))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o2'] }))
  })

  it('the question works from the keyboard: it opens on Cancel, Escape backs out, and Send out confirms', async () => {
    renderMark(mark({ consignment: LEFT }))
    await userEvent.tab()
    expect(button("It's this order")).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    // The safe answer has the focus, inside the question.
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rpcMock).not.toHaveBeenCalled()
    // Back where the person was.
    expect(button("It's this order")).toHaveFocus()

    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    expect(button('Send out')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('confirm_consignment', { ...AT, p_orders: ['o1'] }))
  })

  // ---- beyond the brief: pending and refusals ----

  it('the buttons are disabled while an answer is saving, and stay so once it is saved', async () => {
    let answer!: (v: unknown) => void
    rpcMock.mockReturnValueOnce(new Promise((ok) => { answer = ok }))
    renderMark(mark({ others: [{ order_ref: 'o2', evidence: evidence() }] }))
    await userEvent.click(button("It's this order"))
    expect(button("It's this order")).toBeDisabled()
    expect(button('Not it')).toBeDisabled()
    expect(button('Or one of these')).toBeDisabled()
    answer({ data: { ok: true }, error: null })
    // The mark goes when the refetch lands; until then a second tap must not send it again.
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 0))
    expect(button("It's this order")).toBeDisabled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a refusal or a failure says so on the mark, and the buttons work again', async () => {
    rpcMock.mockResolvedValueOnce({ data: { ok: false, error_code: 'CANCELLED' }, error: null })
    renderMark(mark())
    await userEvent.click(button("It's this order"))
    expect(await screen.findByRole('alert')).toHaveTextContent('That consignment was cancelled in Freight broker 1.')
    expect(button("It's this order")).toBeEnabled()

    rpcMock.mockResolvedValueOnce({ data: null, error: new Error('network down') })
    await userEvent.click(button('Not it'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong — try again.')
    expect(button('Not it')).toBeEnabled()
  })
})

// ---- on the order cards --------------------------------------------------------------------

const BOOKED_AUTO = consignment({ carrier_id: 70011874, number: 'MS70011874', state: 'matched', decision: { kind: 'none' } })
const syncData = (): SyncData => ({
  consignments: [
    consignment({ decision: { kind: 'mark', reason: 'suggest', candidates: [
      { order_ref: 'w1', evidence: evidence() },
      { order_ref: 'w2', evidence: evidence({ weight: 'conflicts' }) },
      { order_ref: 'b1', evidence: evidence({ weight: 'conflicts' }) },
    ] } }),
    BOOKED_AUTO,
    // One consignment for a Wrapped and a Booked order.
    consignment({ carrier_id: 71015400, number: 'MS71015400', decision: { kind: 'mark', reason: 'suggest', pair: ['w2', 'b1'], candidates: [
      { order_ref: 'w2', evidence: evidence() },
      { order_ref: 'b1', evidence: evidence() },
    ] } }),
  ],
  links: [{ carrier: 'broker1', carrier_id: 70011874, order_ref: 'b1', kind: 'auto', applied: 'booked',
    evidence: evidence({ keys: ['po'], pallets: 'agrees' }) }],
  lastRun: null, lastGoodRun: null,
})

function page(ui: React.ReactNode = <FreightPage />) {
  render(<MemoryRouter><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></MemoryRouter>)
}
const card = (customer: string) => screen.getByText(customer).closest('.card') as HTMLElement

describe('on the Freight page cards', () => {
  it('a mark sits on the order it is for, names the other candidates, and answering it leaves the card shut', async () => {
    sync.current = { isSuccess: true, data: syncData() }
    page()
    await userEvent.click(button(/wrapped \(2\)/i))

    const mine = card('Cloverfield Cleaning Supplies')
    expect(within(mine).getByText(FOUND)).toBeInTheDocument()
    expect(within(card('Lantern Bay Motel')).queryByText(FOUND)).toBeNull()

    // The other candidate is named from the orders this page has loaded.
    await userEvent.click(within(mine).getByRole('button', { name: 'Or one of these' }))
    expect(within(mine).getByRole('button', { name: /Lantern Bay Motel #7731/ })).toBeInTheDocument()

    await userEvent.click(within(mine).getByRole('button', { name: 'Not it' }))
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('reject_consignment', { ...AT, p_order: 'w1' }))
    expect(within(mine).queryByText(/Floor/)).toBeNull()
  })

  it('orders on the other freight tab are named too, never by id', async () => {
    sync.current = { isSuccess: true, data: syncData() }
    page()
    await userEvent.click(button(/wrapped \(2\)/i))
    const mine = card('Cloverfield Cleaning Supplies')
    await userEvent.click(within(mine).getByRole('button', { name: 'Or one of these' }))
    const options = within(within(mine).getByRole('list', { name: 'Or one of these' })).getAllByRole('button')
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('Lantern Bay Motel #7731'),
      expect.stringContaining('Vale Street Distributors #9410'),
    ])
    expect(within(card('Lantern Bay Motel')).getByText('One consignment with Vale Street Distributors #9410')).toBeInTheDocument()

    await userEvent.click(button(/booked \(1\)/i))
    expect(within(card('Vale Street Distributors')).getByText('One consignment with Lantern Bay Motel #7731')).toBeInTheDocument()
    expect(screen.queryByText(/Order [0-9a-z]{2}/)).toBeNull()
  })

  it('an order the sync booked says so under its status', async () => {
    sync.current = { isSuccess: true, data: syncData() }
    page()
    await userEvent.click(button(/booked \(1\)/i))
    expect(within(card('Vale Street Distributors')).getByText('Booked automatically from Freight broker 1 MS70011874 · PO ✓ · weight ✓ · pallets ✓'))
      .toBeInTheDocument()
  })

  it('while the sync is loading, or after it failed, the cards show as they always have', async () => {
    sync.current = { isSuccess: false, data: undefined }
    page()
    await userEvent.click(button(/wrapped \(2\)/i))
    expect(screen.getByText('Cloverfield Cleaning Supplies')).toBeInTheDocument()
    expect(screen.queryByText(FOUND)).toBeNull()
    cleanup()

    // A failed refetch keeps the old data in the query; the cards do not show it.
    sync.current = { isSuccess: false, data: syncData() }
    page()
    await userEvent.click(button(/booked \(1\)/i))
    expect(screen.getByText('Vale Street Distributors')).toBeInTheDocument()
    expect(screen.queryByText(/Booked automatically/)).toBeNull()
  })
})

describe('on the Orders page', () => {
  it('shows no marks and no "auto" line: they belong to the Freight page', async () => {
    sync.current = { isSuccess: true, data: syncData() }
    page(<OrdersPage />)
    await userEvent.click(button(/wrapped \(3\)/i))
    expect(screen.getByText('Cloverfield Cleaning Supplies')).toBeInTheDocument()
    expect(screen.getByText('Vale Street Distributors')).toBeInTheDocument()
    expect(screen.queryByText(FOUND)).toBeNull()
    expect(screen.queryByText(/Booked automatically/)).toBeNull()
    expect(screen.queryByText(/One consignment with/)).toBeNull()
  })
})
