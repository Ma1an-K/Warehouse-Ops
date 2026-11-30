import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { useMyShifts, useLogShift } from './shifts'

const eq = vi.fn(); const gte = vi.fn(); const lte = vi.fn(); const order = vi.fn(); const select = vi.fn()
const upsert = vi.fn().mockResolvedValue({ error: null })

function resetChain(rows: unknown[]) {
  order.mockResolvedValue({ data: rows, error: null })
  lte.mockReturnValue({ order })
  gte.mockReturnValue({ lte })
  eq.mockReturnValue({ gte })
  select.mockReturnValue({ eq })
}

vi.mock('./supabase', () => ({ supabase: { from: () => ({ select, upsert }) } }))
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Sam', role: 'admin' }, role: 'admin', status: 'authed' }) }))

const wrapper = ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>

beforeEach(() => { vi.clearAllMocks(); queryClient.clear(); resetChain([]); upsert.mockResolvedValue({ error: null }) })

test('useMyShifts scopes the query to the signed-in user', async () => {
  resetChain([{ work_date: '2026-07-23', time_in: '07:00:00', time_out: '14:30:00', total_hours: '7.5' }])
  const { result } = renderHook(() => useMyShifts('2026-07-23', '2026-07-29'), { wrapper })
  await waitFor(() => expect(result.current.data).toBeDefined())
  // RLS is own-OR-admin, so without this filter an admin would see everyone's rows
  expect(eq).toHaveBeenCalledWith('user_id', 'u1')
  expect(gte).toHaveBeenCalledWith('work_date', '2026-07-23')
  expect(lte).toHaveBeenCalledWith('work_date', '2026-07-29')
  expect(result.current.data![0].total_hours).toBe(7.5) // numeric arrives as a string
})

test('useLogShift upserts on user + date', async () => {
  const { result } = renderHook(() => useLogShift(), { wrapper })
  await result.current.mutateAsync({ work_date: '2026-07-23', time_in: '07:00', time_out: '14:30', notes: null })
  expect(upsert).toHaveBeenCalledWith(
    { user_id: 'u1', work_date: '2026-07-23', time_in: '07:00', time_out: '14:30', notes: null },
    { onConflict: 'user_id,work_date' },
  )
})
