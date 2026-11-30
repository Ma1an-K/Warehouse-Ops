import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ManufacturingLogPage } from './ManufacturingLogPage'
import type { LogRecord } from '../lib/manufacturingLog'

vi.mock('../lib/payweek', async (orig) => ({
  ...(await orig<typeof import('../lib/payweek')>()),
  melbourneToday: () => '2026-08-05',
}))

const byDay: Record<string, LogRecord[]> = {
  '2026-08-05': [
    { id: 'wrap-1', created_at: '2026-08-04T23:47:00Z', quantity: 6, size_code: '20L', source: 'wrap_inferred',
      product_name: 'Neutral Floor Wash', actor_name: 'Sarah' },
    { id: 'run-1', created_at: '2026-08-04T21:12:00Z', quantity: 24, size_code: '5L', source: 'manual',
      product_name: 'Citrus Degreaser', actor_name: 'Ben' },
  ],
  '2026-08-04': [],
}
const editMutate = vi.fn()
const deleteMutate = vi.fn()
vi.mock('../lib/manufacturing', () => ({
  useManufacturingLog: (date: string) => ({ data: byDay[date] ?? [], isLoading: false, error: null }),
  useEditManufacture: () => ({ mutateAsync: editMutate, isPending: false }),
  useDeleteManufacture: () => ({ mutateAsync: deleteMutate, isPending: false }),
}))
beforeEach(() => { editMutate.mockReset(); deleteMutate.mockReset() })

const rowTexts = () =>
  [...document.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent!.trim()))

test('lists the day newest first, with who did each', () => {
  render(<ManufacturingLogPage />)
  // The product cell carries the size too — shown only on a narrow screen, where
  // the Size column is hidden so the boxes fit without scrolling sideways.
  expect(rowTexts()).toEqual([
    ['09:47', 'Sarah', 'Neutral Floor Wash · 20Lfrom wrap', '20L', '6', ''],
    ['07:12', 'Ben', 'Citrus Degreaser · 5L', '5L', '24', 'Edit'],
  ])
})

test('a wrap-inferred run is marked so nobody reads it as a recorded batch', () => {
  render(<ManufacturingLogPage />)
  const wrapRow = screen.getByText('Neutral Floor Wash').closest('tr')!
  expect(within(wrapRow).getByText(/from wrap/i)).toBeInTheDocument()
  const madeRow = screen.getByText('Citrus Degreaser').closest('tr')!
  expect(within(madeRow).queryByText(/from wrap/i)).toBeNull()
})

test('shows the day total, wrap-inferred boxes included', () => {
  render(<ManufacturingLogPage />)
  expect(screen.getByLabelText('day total')).toHaveTextContent('30 boxes')
})

test('opens on today with the forward step disabled', () => {
  render(<ManufacturingLogPage />)
  expect(screen.getByText(/Wed 5 Aug/)).toBeInTheDocument()
  expect(screen.getByText('(today)')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /next day/i })).toBeDisabled()
})

test('stepping back to a quiet day says so instead of showing an empty table', async () => {
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: /previous day/i }))
  expect(screen.getByText(/Nothing recorded on Tue 4 Aug/)).toBeInTheDocument()
  expect(document.querySelector('tbody')).toBeNull()
  expect(screen.queryByLabelText('day total')).toBeNull()
})

test('the window stops at seven days — six steps back, then the arrow is spent', async () => {
  render(<ManufacturingLogPage />)
  const back = () => screen.getByRole('button', { name: /previous day/i })
  for (let i = 0; i < 6; i++) {
    expect(back()).toBeEnabled()
    await userEvent.click(back())
  }
  // the date in the header, not the "nothing recorded on …" line, which repeats it
  const head = document.querySelector('.page-head') as HTMLElement
  expect(within(head).getByText(/Thu 30 Jul/)).toBeInTheDocument()   // 5 Aug - 6 days
  expect(back()).toBeDisabled()
})

test('only a recorded run can be edited — a wrap-inferred row has no control', () => {
  render(<ManufacturingLogPage />)
  expect(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /edit Neutral Floor Wash/ })).toBeNull()
})

test('saving a new quantity sends the record id and the number', async () => {
  editMutate.mockResolvedValue({ ok: true, stock_delta: -22 })
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' }))
  const box = screen.getByRole('spinbutton', { name: 'boxes for Citrus Degreaser 5L' })
  expect(box).toHaveValue(24)
  await userEvent.clear(box)
  await userEvent.type(box, '2')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(editMutate).toHaveBeenCalledWith({ record_id: 'run-1', qty: 2 })
  expect(screen.queryByRole('spinbutton')).toBeNull()   // editor closed
})

test('save is disabled on an empty or zero quantity — delete is how a run goes to nothing', async () => {
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' }))
  const box = screen.getByRole('spinbutton')
  await userEvent.clear(box)
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  await userEvent.type(box, '0')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(editMutate).not.toHaveBeenCalled()
})

test('when the boxes are already on orders the refusal says how many are on hand', async () => {
  editMutate.mockResolvedValue({ ok: false, error_code: 'STOCK_SHORT', detail: '3' })
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' }))
  const box = screen.getByRole('spinbutton')
  await userEvent.clear(box)
  await userEvent.type(box, '1')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert')).toHaveTextContent(/Only 3 of these boxes are still in live stock/)
  expect(screen.getByRole('spinbutton')).toBeInTheDocument()   // editor stays open to retry
})

test('delete asks first, then removes the run', async () => {
  deleteMutate.mockResolvedValue({ ok: true, stock_delta: -24 })
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(deleteMutate).not.toHaveBeenCalled()
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('24 × Citrus Degreaser 5L')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
  expect(deleteMutate).toHaveBeenCalledWith({ record_id: 'run-1' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('cancel closes the editor without saving', async () => {
  render(<ManufacturingLogPage />)
  await userEvent.click(screen.getByRole('button', { name: 'edit Citrus Degreaser 5L' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('spinbutton')).toBeNull()
  expect(editMutate).not.toHaveBeenCalled()
})
