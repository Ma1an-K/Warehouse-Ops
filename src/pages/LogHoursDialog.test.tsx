import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LogHoursDialog } from './LogHoursDialog'

const log = vi.fn().mockResolvedValue(undefined)
vi.mock('../lib/shifts', () => ({ useLogShift: () => ({ mutateAsync: log, isPending: false }) }))

const TODAY = '2026-07-29'
beforeEach(() => { log.mockClear(); log.mockResolvedValue(undefined) })

test('defaults to the given date and logs it', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  expect(screen.getByLabelText('work date')).toHaveValue(TODAY)
  await userEvent.type(screen.getByLabelText('time in'), '07:00')
  await userEvent.type(screen.getByLabelText('time out'), '14:30')
  expect(screen.getByText(/Total: 7\.5 hours/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  await waitFor(() => expect(log).toHaveBeenCalledWith({ work_date: TODAY, time_in: '07:00', time_out: '14:30', notes: null }))
})

test('an existing shift opens pre-filled and saves as an update', async () => {
  const existing = { work_date: '2026-07-23', time_in: '07:00:00', time_out: '14:30:00', total_hours: 7.5, notes: 'Left early — dentist' }
  render(<LogHoursDialog date="2026-07-23" existing={existing} today={TODAY} onDone={() => {}} />)
  expect(screen.getByLabelText('time in')).toHaveValue('07:00')
  expect(screen.getByLabelText('time out')).toHaveValue('14:30')
  expect(screen.getByRole('button', { name: /update hours/i })).toBeInTheDocument()
})

test('rejects a future date', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  await userEvent.clear(screen.getByLabelText('work date'))
  await userEvent.type(screen.getByLabelText('work date'), '2026-07-30')
  await userEvent.type(screen.getByLabelText('time in'), '07:00')
  await userEvent.type(screen.getByLabelText('time out'), '14:30')
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  expect(screen.getByRole('alert')).toHaveTextContent("You can't log hours for a future date.")
  expect(log).not.toHaveBeenCalled()
})

test('requires both times', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  await userEvent.type(screen.getByLabelText('time in'), '07:00')
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter both a start and a finish time.')
  expect(log).not.toHaveBeenCalled()
})

test('rejects a finish time at or before the start', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  await userEvent.type(screen.getByLabelText('time in'), '17:00')
  await userEvent.type(screen.getByLabelText('time out'), '09:00')
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  expect(screen.getByRole('alert')).toHaveTextContent(/Overnight shifts aren't supported/)
  expect(log).not.toHaveBeenCalled()
})

test('a note is saved with the hours it explains', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  await userEvent.type(screen.getByLabelText('time in'), '07:00')
  await userEvent.type(screen.getByLabelText('time out'), '14:30')
  await userEvent.type(screen.getByLabelText('notes'), 'Left early - dentist')
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  await waitFor(() => expect(log).toHaveBeenCalledWith(
    { work_date: TODAY, time_in: '07:00', time_out: '14:30', notes: 'Left early - dentist' }))
})

test('an existing note comes back for editing', () => {
  const existing = { work_date: '2026-07-23', time_in: '07:00:00', time_out: '14:30:00', total_hours: 7.5, notes: 'Covered the run' }
  render(<LogHoursDialog date="2026-07-23" existing={existing} today={TODAY} onDone={() => {}} />)
  expect(screen.getByLabelText('notes')).toHaveValue('Covered the run')
})

test('whitespace is not a note — it saves as nothing', async () => {
  render(<LogHoursDialog date={TODAY} existing={undefined} today={TODAY} onDone={() => {}} />)
  await userEvent.type(screen.getByLabelText('time in'), '07:00')
  await userEvent.type(screen.getByLabelText('time out'), '14:30')
  await userEvent.type(screen.getByLabelText('notes'), '   ')
  await userEvent.click(screen.getByRole('button', { name: /log hours/i }))
  await waitFor(() => expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ notes: null })))
})
