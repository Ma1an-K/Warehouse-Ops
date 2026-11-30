import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShiftsPage } from './ShiftsPage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-07-29', // a Wednesday: last day of the Thu 23 – Wed 29 week
}))

const week = [
  { work_date: '2026-07-23', time_in: '07:00:00', time_out: '14:30:00', total_hours: 7.5 },
  { work_date: '2026-07-25', time_in: '09:00:00', time_out: '13:00:00', total_hours: 4, notes: 'Half day - appointment' },
]
vi.mock('../lib/shifts', () => ({
  useMyShifts: (from: string) => ({
    data: from === '2026-07-23' ? week : [...week, { work_date: '2026-07-10', time_in: '09:00:00', time_out: '17:00:00', total_hours: 8 }],
    isLoading: false,
  }),
}))
vi.mock('./LogHoursDialog', () => ({
  LogHoursDialog: ({ date, onDone }: { date: string; onDone: () => void }) =>
    <div role="dialog">dialog for {date}<button onClick={onDone}>close</button></div>,
}))

test('shows the Thursday-Wednesday week with all seven days', () => {
  render(<ShiftsPage />)
  expect(screen.getAllByText(/Thu 23 Jul – Wed 29 Jul/).length).toBeGreaterThan(0)
  for (const d of ['Thu 23 Jul', 'Fri 24 Jul', 'Sat 25 Jul', 'Sun 26 Jul', 'Mon 27 Jul', 'Tue 28 Jul', 'Wed 29 Jul']) {
    expect(screen.getByText(d)).toBeInTheDocument()
  }
})

test('summarises days worked and hours for the week and the last 30 days', () => {
  render(<ShiftsPage />)
  expect(screen.getByLabelText('week summary')).toHaveTextContent(/11\.5\s*hours/)
  expect(screen.getByLabelText('week summary')).toHaveTextContent('2 days worked')
  expect(screen.getByLabelText('month summary')).toHaveTextContent('19.5 hours over 3 days')
})

test('the forward arrow is disabled on the current week', async () => {
  render(<ShiftsPage />)
  expect(screen.getByRole('button', { name: /next week/i })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: /previous week/i }))
  expect(screen.getAllByText(/Thu 16 Jul – Wed 22 Jul/).length).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: /next week/i })).toBeEnabled()
})

test('a day with hours offers edit, an empty day offers add', async () => {
  render(<ShiftsPage />)
  expect(screen.getByRole('button', { name: /edit Thu 23 Jul/i })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /add Fri 24 Jul/i }))
  expect(screen.getByRole('dialog')).toHaveTextContent('dialog for 2026-07-24')
})

test('Log hours opens the dialog on today', async () => {
  render(<ShiftsPage />)
  await userEvent.click(screen.getByRole('button', { name: /^log hours$/i }))
  expect(screen.getByRole('dialog')).toHaveTextContent('dialog for 2026-07-29')
})

test('a worker sees the note they logged, so they can correct it', () => {
  render(<ShiftsPage />)
  expect(screen.getByText('Half day - appointment')).toBeInTheDocument()
})
