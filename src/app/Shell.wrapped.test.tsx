import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { queryClient } from '../lib/queryClient'
import { __resetRealtime } from '../lib/realtime'
import { Shell } from './Shell'

// The Wrapped alert and the Freight count, through the Shell that every page
// sits in. The database and realtime are faked at the supabase client: orders
// rows come in as realtime UPDATEs, as they do from the real thing.

type Row = { id: string; status: string; wrapped_at: string | null; customer_name: string; invoice_number: string | null; wrapped_by: string | null }

let wrapTimes: { id: string; status: string; wrapped_at: string | null }[] = []
let switchOn = false
const handlers: { table: string; event: string; cb: (p: { new: Row }) => void }[] = []

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => table === 'users'
        ? { eq: () => ({ single: async () => ({ data: { wrapped_alerts: switchOn }, error: null }) }) }
        : { in: async () => ({ data: wrapTimes, error: null }) },
    }),
    channel: () => {
      const ch = {
        on: (_type: string, f: { table: string; event: string }, cb: (p: { new: Row }) => void) => {
          handlers.push({ table: f.table, event: f.event, cb }); return ch
        },
        subscribe: () => ch,
      }
      return ch
    },
    removeChannel: async () => 'ok',
  },
}))
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me', name: 'Alex' }, role: 'employee', logout: vi.fn() }) }))
vi.mock('./routes', () => ({ AppRoutes: () => <p>some page</p> }))

function Where() { return <p data-testid="where">{useLocation().pathname + useLocation().search}</p> }

function show() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/stock']}><Shell /><Where /></MemoryRouter>
    </QueryClientProvider>,
  )
}

/** The database changes an orders row: the snapshot reads it from now on, and realtime announces it. */
function update(row: Row) {
  wrapTimes = [...wrapTimes.filter((o) => o.id !== row.id), ...(['wrapped', 'booked'].includes(row.status) ? [{ id: row.id, status: row.status, wrapped_at: row.wrapped_at }] : [])]
  act(() => { for (const h of handlers) if (h.table === 'orders' && (h.event === 'UPDATE' || h.event === '*')) h.cb({ new: row }) })
}

const T1 = '2026-11-29T01:00:00.123456+00:00'
const T2 = '2026-11-29T02:00:00.5+00:00'
const acme = (over: Partial<Row> = {}): Row => ({ id: 'o1', status: 'wrapped', wrapped_at: T2, customer_name: 'Acme Cleaning', invoice_number: 'INV-1042', wrapped_by: 'sam', ...over })

/** Shown, with the snapshot loaded, so the alert knows what was already wrapped. */
async function ready() {
  show()
  await waitFor(() => expect(handlers.some((h) => h.event === 'UPDATE')).toBe(true))
  await waitFor(() => expect(queryClient.getQueryData(['orders', 'wrap-times'])).toBeDefined())
  await waitFor(() => expect(queryClient.getQueryData(['wrapped-alerts', 'me'])).toBeDefined())
}

beforeEach(() => {
  queryClient.clear(); __resetRealtime(); handlers.length = 0
  wrapTimes = []; switchOn = true
})

describe('who sees the Wrapped alert', () => {
  test('someone else wrapping an Order shows it, naming customer and invoice, on whatever page', async () => {
    await ready()
    update(acme())
    const note = await screen.findByRole('status')
    expect(note).toHaveTextContent('Acme Cleaning')
    expect(note).toHaveTextContent('INV-1042')
  })

  test('tapping it opens the Freight page at that Order and dismisses it', async () => {
    await ready()
    update(acme())
    await userEvent.click(within(await screen.findByRole('status')).getByRole('link', { name: /Acme Cleaning/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/freight?order=o1')
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('the close button dismisses it', async () => {
    await ready()
    update(acme())
    await userEvent.click(within(await screen.findByRole('status')).getByRole('button', { name: /dismiss/i }))
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('not with the switch off', async () => {
    switchOn = false
    await ready()
    update(acme())
    await act(async () => {})
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('not for an Order I wrapped myself', async () => {
    await ready()
    update(acme({ wrapped_by: 'me' }))
    await act(async () => {})
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('not for other changes to an Order already Wrapped: measurements, No pallet, notes', async () => {
    wrapTimes = [{ id: 'o1', status: 'wrapped', wrapped_at: T1 }]
    await ready()
    // Realtime spells the same moment differently from the API.
    update(acme({ wrapped_at: '2026-11-29T01:00:00.123456Z' }))
    update(acme({ wrapped_at: '2026-11-29 11:00:00.123+10' }))
    await act(async () => {})
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('not for an Order moved back from Booked to Wrapped', async () => {
    wrapTimes = [{ id: 'o1', status: 'booked', wrapped_at: T1 }]
    await ready()
    update(acme({ wrapped_at: T1 }))
    await act(async () => {})
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('not for an in-progress Order changing, nor one Booked as it was wrapped (auto-book), nor its Undo', async () => {
    await ready()
    update(acme({ status: 'in_progress', wrapped_at: null, wrapped_by: null }))
    update(acme({ status: 'booked' }))
    update(acme({ status: 'wrapped' })) // Undo: back to Wrapped, same wrap
    await act(async () => {})
    expect(screen.queryByText('Acme Cleaning')).toBeNull()
  })

  test('a second wrap of the same Order after moving it back is announced again', async () => {
    wrapTimes = [{ id: 'o1', status: 'wrapped', wrapped_at: T1 }]
    await ready()
    update(acme({ status: 'in_progress', wrapped_at: null, wrapped_by: null }))
    update(acme({ wrapped_at: T2 }))
    expect(await screen.findByText('Acme Cleaning')).toBeInTheDocument()
  })

  test('several wraps stack, newest first', async () => {
    await ready()
    update(acme())
    update(acme({ id: 'o2', customer_name: 'Bright Pools', invoice_number: 'INV-7' }))
    const notes = await screen.findAllByRole('status')
    expect(notes).toHaveLength(2)
    expect(notes[0]).toHaveTextContent('Bright Pools')
  })
})

describe('the Freight menu item', () => {
  const freight = () => screen.getByRole('link', { name: /freight/i })

  test('shows the Wrapped count, not the Booked ones', async () => {
    wrapTimes = [
      { id: 'a', status: 'wrapped', wrapped_at: T1 },
      { id: 'b', status: 'wrapped', wrapped_at: T1 },
      { id: 'c', status: 'booked', wrapped_at: T1 },
    ]
    show()
    await waitFor(() => expect(freight()).toHaveTextContent('2'))
    expect(freight()).toHaveAccessibleName(/2 wrapped/i)
  })

  test('updates live as Orders are wrapped and booked', async () => {
    wrapTimes = [{ id: 'a', status: 'wrapped', wrapped_at: T1 }]
    await ready()
    await waitFor(() => expect(freight()).toHaveTextContent('1'))
    update(acme())
    await waitFor(() => expect(freight()).toHaveTextContent('2'))
    update(acme({ id: 'a', status: 'booked', wrapped_at: T1 }))
    await waitFor(() => expect(freight()).toHaveTextContent('1'))
  })

  test('shows nothing when none are waiting', async () => {
    wrapTimes = [{ id: 'c', status: 'booked', wrapped_at: T1 }]
    await ready()
    expect(freight()).toHaveAccessibleName('Freight')
  })
})
