import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportsPage } from './ReportsPage'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-07-30',
}))

// the Manufacturing view's own dependencies
vi.mock('../lib/manufacturedGrid', async (orig) => await orig())
vi.mock('../lib/madeWorkbook', () => ({ downloadMadeWorkbook: vi.fn() }))
vi.mock('../lib/manufacturing', () => ({ useManufacturedOn: () => ({ data: [], isLoading: false }) }))
vi.mock('../lib/products', () => ({ useProductsInCatalogueOrder: () => ({ data: [{ id: 'p1', name: 'Citrus Degreaser' }] }) }))

// the Timesheets view's dependencies
const download = vi.fn()
vi.mock('../lib/timesheetWorkbook', () => ({ downloadTimesheetWorkbook: (...a: unknown[]) => download(...a) }))
const setVisibility = vi.fn()
vi.mock('../lib/timesheets', () => ({
  useActiveUsers: () => ({ data: [
    { id: 'u1', name: 'Alex Moreau', show_in_timesheets: true },
    { id: 'u2', name: 'Tom', show_in_timesheets: true },
    { id: 'u3', name: 'Office Admin', show_in_timesheets: false },
  ] }),
  useSetTimesheetVisibility: () => ({ mutate: setVisibility }),
  // the current pay week is Thu 30 Jul - Wed 5 Aug 2026
  useShiftsInRange: () => ({ data: [
    { user_id: 'u1', user_name: 'Alex Moreau', work_date: '2026-07-30', time_in: '10:30:00', time_out: '17:30:00', total_hours: 7, notes: 'Left early - dentist' },
    { user_id: 'u2', user_name: 'Tom', work_date: '2026-08-03', time_in: '08:00:00', time_out: '16:00:00', total_hours: 8, notes: null },
  ] }),
  useManufacturedBetween: () => ({ data: [{ made_on: '2026-07-30', product_id: 'p1', size_code: '5L', quantity: 3 }] }),
}))

beforeEach(() => { download.mockClear() })

test('starts on the Manufacturing view', () => {
  render(<ReportsPage />)
  expect(screen.getByText('Products')).toBeInTheDocument()      // the grid header
  expect(screen.queryByLabelText('show Alex Moreau')).toBeNull()
})

test('the pill switches to Timesheets and back', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  expect(screen.getByLabelText('show Alex Moreau')).toBeInTheDocument()
  expect(screen.queryByText('Products')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /^manufacturing$/i }))
  expect(screen.getByText('Products')).toBeInTheDocument()
})

test('timesheets open on the current pay week', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  expect(screen.getByText(/Thu 30 Jul – Wed 5 Aug/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /next week/i })).toBeDisabled()
})

test('the table lists all seven days for the selected employee', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  // Alex Moreau is first alphabetically, so selected by default
  expect(screen.getByLabelText('show Alex Moreau')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('30/07/2026')).toBeInTheDocument()
  expect(screen.getByText('05/08/2026')).toBeInTheDocument()
  expect(screen.getByText('10:30')).toBeInTheDocument()   // seconds stripped
  expect(screen.getByText('17:30')).toBeInTheDocument()
  expect(screen.getByLabelText('week total')).toHaveTextContent('Week total: 7')
})

test('switching employee shows their hours instead', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByLabelText('show Tom'))
  expect(screen.getByText('08:00')).toBeInTheDocument()
  expect(screen.queryByText('10:30')).toBeNull()          // Alex Moreau's hours are gone
  expect(screen.getByLabelText('week total')).toHaveTextContent('Week total: 8')
})

test('week and month jumps move the displayed week', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByRole('button', { name: /previous week/i }))
  expect(screen.getByText(/Thu 23 Jul – Wed 29 Jul/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /previous month/i }))
  expect(screen.getByText(/Thu 18 Jun – Wed 24 Jun/)).toBeInTheDocument() // the example workbook's week
  expect(screen.getByRole('button', { name: /next week/i })).toBeEnabled()
})

test('the export summarises what will be included', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  expect(screen.getByLabelText('export summary')).toHaveTextContent('2 employees · 1 manufacturing day')
})

test("everyone's download sends the week, everybody's shifts and the manufacturing", async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByRole('button', { name: /download everyone/i }))
  await waitFor(() => expect(download).toHaveBeenCalledWith(expect.objectContaining({
    from: '2026-07-30', to: '2026-08-05',
    shifts: expect.arrayContaining([expect.objectContaining({ user_name: 'Alex Moreau' })]),
    records: [expect.objectContaining({ made_on: '2026-07-30' })],
    products: [{ id: 'p1', name: 'Citrus Degreaser' }],
    includeManufacturing: true,
  })))
  expect(download.mock.calls[0][0].onlyUserId).toBeUndefined()
})

test('the personal download is limited to the selected employee, without manufacturing', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByRole('button', { name: /download Alex Moreau/i }))
  await waitFor(() => expect(download).toHaveBeenCalledWith(expect.objectContaining({
    from: '2026-07-30', to: '2026-08-05',
    onlyUserId: 'u1', personName: 'Alex Moreau', includeManufacturing: false,
  })))
})

test('the personal button names whoever is selected', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByLabelText('show Tom'))
  expect(screen.getByRole('button', { name: /download Tom/i })).toBeInTheDocument()
})



test('hidden people get no pill, but can be re-included from Manage people', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  // Office Admin is hidden, so has no pill
  expect(screen.queryByLabelText('show Office Admin')).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: /manage people/i }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByLabelText('include Alex Moreau')).toBeChecked()
  expect(within(dialog).getByLabelText('include Office Admin')).not.toBeChecked()

  await userEvent.click(within(dialog).getByLabelText('include Office Admin'))
  expect(setVisibility).toHaveBeenCalledWith({ userId: 'u3', show: true })
})

test('the manage dialog says hiding someone does not affect the export', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: /timesheets/i }))
  await userEvent.click(screen.getByRole('button', { name: /manage people/i }))
  expect(screen.getByRole('dialog')).toHaveTextContent(/still includes everyone who worked/i)
})

test('a note is shown against the day it explains', async () => {
  render(<ReportsPage />)
  await userEvent.click(screen.getByRole('button', { name: 'Timesheets' }))
  const row = screen.getByText('30/07/2026').closest('tr')!
  expect(within(row).getByText('Left early - dentist')).toBeInTheDocument()
  // a day with no note is blank, not "null"
  const quiet = screen.getByText('31/07/2026').closest('tr')!
  expect(quiet.textContent).not.toMatch(/null/)
})
