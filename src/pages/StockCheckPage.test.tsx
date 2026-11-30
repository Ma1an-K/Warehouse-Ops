import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { StockCheckPage } from './StockCheckPage'
import { SHELF_LIST } from '../lib/stockCheckList'
import type { StockRow } from '../lib/stock'
import type { CheckItem, StockCheck } from '../lib/stockCheck'

vi.mock('../lib/productColours', () => ({ useProductColours: () => () => null }))

// One product id per name, so a product's sizes share it as they do in the catalogue.
const idOf = (name: string) => `id-${name}`
const fullStock = (): StockRow[] => {
  const seen = new Set<string>()
  return SHELF_LIST.flatMap((s) => s.rows).filter((r) => !seen.has(r.name + r.size) && seen.add(r.name + r.size))
    .map((r) => ({ product_id: idOf(r.name), product_name: r.name, size_code: r.size, quantity: 5 }))
}
let stock: StockRow[] | undefined = []
let stockError = false
vi.mock('../lib/stock', () => ({ useStock: () => ({ data: stock, isLoading: false, isError: stockError }) }))

let open: StockCheck | null = null
const m = vi.hoisted(() => ({
  correct: vi.fn(), setQty: vi.fn(), manufacture: vi.fn(), uncheck: vi.fn(), finish: vi.fn(), discard: vi.fn(),
}))
vi.mock('../lib/stockCheck', async (orig) => {
  const hook = (fn: ReturnType<typeof vi.fn>) => () => ({ mutateAsync: fn, isPending: false })
  return {
    ...(await orig<typeof import('../lib/stockCheck')>()),
    useOpenStockCheck: () => ({ data: open, isLoading: false }),
    useCheckCorrect: hook(m.correct), useCheckSetQuantity: hook(m.setQty), useCheckManufacture: hook(m.manufacture),
    useCheckUncheck: hook(m.uncheck), useFinishCheck: hook(m.finish), useDiscardCheck: hook(m.discard),
  }
})

const item = (name: string, size: string, position: number, over: Partial<CheckItem> = {}): CheckItem => ({
  product_id: idOf(name), size_code: size, position, result: 'correct', qty_seen: 5, qty_set: null, manufactured: 0,
  checked_by_name: 'Sam', checked_at: '2026-11-09T01:00:00Z', product_name: name, ...over,
})
const aCheck = (items: CheckItem[]): StockCheck => ({
  id: 'chk-1', started_by_name: 'Sam', started_at: '2026-11-08T20:30:00Z',
  finished_by_name: null, finished_at: null, unchecked: null, items,
})

const show = () => render(
  <MemoryRouter initialEntries={['/stock/check']}>
    <Routes>
      <Route path="/stock/check" element={<StockCheckPage />} />
      <Route path="/stock/checks" element={<p>past checks page</p>} />
    </Routes>
  </MemoryRouter>,
)
const row = (name: string, size: string) => screen.getByRole('listitem', { name: `${name} ${size}` })

beforeEach(() => {
  stock = fullStock(); open = null; stockError = false
  for (const fn of Object.values(m)) fn.mockReset().mockResolvedValue({ ok: true, check_id: 'chk-1' })
})

test('rows come in shelf order under their size headings', () => {
  show()
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent))
    .toEqual(['5L', '750ml', '1L', '10L', '20L', 'Redgum'])
  const first = screen.getAllByRole('listitem')[0]
  expect(first).toHaveAccessibleName('Neutral Floor Wash 5L')
  expect(within(first).getByText('5')).toBeInTheDocument()
  expect(screen.getByText('0 of 62 checked')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /finish check/i })).toBeNull()
  expect(screen.getByRole('link', { name: /past checks/i })).toHaveAttribute('href', '/stock/checks')
})

test('Correct saves at once with the number shown', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'correct Neutral Floor Wash 5L' }))
  expect(m.correct).toHaveBeenCalledWith({
    product_id: idOf('Neutral Floor Wash'), size_code: '5L', position: 0, expected_qty: 5, check_id: null })
})

test('Incorrect offers the two fixes and saves nothing', async () => {
  show()
  const r = row('Neutral Floor Wash', '5L')
  await userEvent.click(within(r).getByRole('button', { name: /^incorrect/i }))
  expect(within(r).getByRole('button', { name: 'Manufacture' })).toBeInTheDocument()
  expect(within(r).getByRole('button', { name: 'Change stock level' })).toBeInTheDocument()
  for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled()
  await userEvent.click(within(r).getByRole('button', { name: 'Cancel' }))
  expect(within(r).getByRole('button', { name: /^correct/i })).toBeInTheDocument()
})

test('a change sends the new and the shown number, and a moved stock asks for a re-check', async () => {
  open = aCheck([item('Toilet Bowl Gel', '5L', 3)])
  m.setQty.mockResolvedValueOnce({ ok: false, error_code: 'STOCK_CHANGED', detail: '6' })
  show()
  const r = row('Carpet Extraction', '5L')
  await userEvent.click(within(r).getByRole('button', { name: /^incorrect/i }))
  await userEvent.click(within(r).getByRole('button', { name: 'Change stock level' }))
  const dialog = screen.getByRole('dialog', { name: 'Change stock level' })
  const box = within(dialog).getByLabelText('Carpet Extraction 5L — boxes on the shelf')
  expect(box).toHaveValue('5')
  await userEvent.keyboard('7{Enter}')
  expect(m.setQty).toHaveBeenCalledWith({
    product_id: idOf('Carpet Extraction'), size_code: '5L', position: 1, new_qty: 7, expected_qty: 5, check_id: 'chk-1' })
  // Refused: the popup stays, says the fresh number, and the next save is against it.
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('now 6 — re-check')
  await userEvent.clear(box); await userEvent.type(box, '7{Enter}')
  expect(m.setQty).toHaveBeenLastCalledWith(expect.objectContaining({ new_qty: 7, expected_qty: 6 }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a manufacture sends the boxes made', async () => {
  show()
  const r = row('Multi-Purpose Base', '750ml')
  await userEvent.click(within(r).getByRole('button', { name: /^incorrect/i }))
  await userEvent.click(within(r).getByRole('button', { name: 'Manufacture' }))
  const dialog = screen.getByRole('dialog', { name: 'Record a manufacture' })
  expect(within(dialog).getByLabelText('Multi-Purpose Base 750ml — boxes made')).toHaveValue('')
  await userEvent.keyboard('4{Enter}')
  expect(m.manufacture).toHaveBeenCalledWith({
    product_id: idOf('Multi-Purpose Base'), size_code: '750ml', position: 17, qty: 4, check_id: null })
})

test('a listed product missing from stock is named at the foot and leaves the count', () => {
  stock = fullStock().filter((s) => !(s.product_name === 'Bin & Chute Wash' && s.size_code === '5L'))
  show()
  expect(screen.getByText('0 of 61 checked')).toBeInTheDocument()
  expect(screen.getByText('Not found in the catalogue: Bin & Chute Wash 5L.')).toBeInTheDocument()
})

test('an open check shows who started it and what is done', () => {
  open = aCheck([
    item('Neutral Floor Wash', '5L', 0),
    item('Carpet Extraction', '5L', 1, { result: 'incorrect', qty_set: 7 }),
    item('Toilet Bowl Gel', '5L', 3, { result: 'incorrect', manufactured: 4 }),
  ])
  show()
  expect(screen.getByText('Started by Sam, Mon 9 Nov')).toBeInTheDocument()
  expect(screen.getByText('3 of 62 checked')).toBeInTheDocument()
  expect(within(row('Neutral Floor Wash', '5L')).getByText('✓ Correct')).toBeInTheDocument()
  expect(within(row('Carpet Extraction', '5L')).getByText('5 → 7')).toBeInTheDocument()
  const made = row('Toilet Bowl Gel', '5L')
  expect(within(made).getByText('Manufactured 4 · now 5')).toBeInTheDocument()
  // A fixed row can be fixed again.
  expect(within(made).getByRole('button', { name: 'Change stock level' })).toBeInTheDocument()
  expect(within(made).queryByRole('button', { name: /^correct/i })).toBeNull()
})

test('Undo takes back a Correct', async () => {
  open = aCheck([item('Neutral Floor Wash', '5L', 0)])
  show()
  await userEvent.click(within(row('Neutral Floor Wash', '5L')).getByRole('button', { name: /undo/i }))
  expect(m.uncheck).toHaveBeenCalledWith({ check_id: 'chk-1', product_id: idOf('Neutral Floor Wash'), size_code: '5L' })
})

test('finishing with rows unanswered asks first, then sends them', async () => {
  open = aCheck([
    item('Neutral Floor Wash', '5L', 0), item('Carpet Extraction', '5L', 1), item('Odour Neutraliser', '5L', 2)])
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Finish check' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('59 products have not been checked. Finish anyway?')
  expect(m.finish).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Finish check' }))
  const sent = m.finish.mock.calls[0][0]
  expect(sent.check_id).toBe('chk-1')
  expect(sent.unchecked).toHaveLength(59)
  expect(sent.unchecked[0]).toEqual({ name: 'Toilet Bowl Gel', size: '5L' })
  expect(await screen.findByText('past checks page')).toBeInTheDocument()
})

test('a fully answered check finishes without asking', async () => {
  open = aCheck(SHELF_LIST.flatMap((s) => s.rows).map((r, i) => item(r.name, r.size, i)))
  show()
  expect(screen.getByText('62 of 62 checked')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Finish check' }))
  expect(m.finish).toHaveBeenCalledWith({ check_id: 'chk-1', unchecked: [] })
})

test('discard says the stock stays changed', async () => {
  open = aCheck([item('Neutral Floor Wash', '5L', 0)])
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Stock numbers already changed stay changed.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }))
  expect(m.discard).toHaveBeenCalledWith({ check_id: 'chk-1' })
})

test('a check closed elsewhere says so', async () => {
  open = aCheck([item('Toilet Bowl Gel', '5L', 3)])
  m.correct.mockResolvedValueOnce({ ok: false, error_code: 'CHECK_CLOSED' })
  show()
  await userEvent.click(screen.getByRole('button', { name: 'correct Neutral Floor Wash 5L' }))
  expect(await screen.findByText('This check was finished or discarded on another device.')).toBeInTheDocument()
})

test('a moved stock on Correct shows the fresh number on the row', async () => {
  m.correct.mockResolvedValueOnce({ ok: false, error_code: 'STOCK_CHANGED', detail: '6' })
  show()
  await userEvent.click(screen.getByRole('button', { name: 'correct Neutral Floor Wash 5L' }))
  expect(await within(row('Neutral Floor Wash', '5L')).findByText('now 6 — re-check')).toBeInTheDocument()
})

test('a failure that throws is reported, not swallowed', async () => {
  m.correct.mockRejectedValueOnce(new Error('offline'))
  show()
  await userEvent.click(screen.getByRole('button', { name: 'correct Neutral Floor Wash 5L' }))
  expect(await within(row('Neutral Floor Wash', '5L')).findByText('Something went wrong — try again.')).toBeInTheDocument()
})

test('everything is reachable by keyboard', async () => {
  show()
  await userEvent.tab() // Past checks
  await userEvent.tab()
  expect(screen.getByRole('button', { name: 'correct Neutral Floor Wash 5L' })).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(m.correct).toHaveBeenCalled()
})

const page = () => (
  <MemoryRouter initialEntries={['/stock/check']}>
    <Routes><Route path="/stock/check" element={<StockCheckPage />} /></Routes>
  </MemoryRouter>
)

test('a popup opened on a check sends that check, even if it has since been closed elsewhere', async () => {
  open = aCheck([item('Toilet Bowl Gel', '5L', 3)])
  const view = render(page())
  const r = row('Carpet Extraction', '5L')
  await userEvent.click(within(r).getByRole('button', { name: /^incorrect/i }))
  await userEvent.click(within(r).getByRole('button', { name: 'Change stock level' }))
  // Another device finishes the check; the live query drops it behind the popup.
  open = null
  view.rerender(page())
  m.setQty.mockResolvedValueOnce({ ok: false, error_code: 'CHECK_CLOSED' })
  await userEvent.keyboard('7{Enter}')
  expect(m.setQty).toHaveBeenCalledWith(expect.objectContaining({ check_id: 'chk-1', new_qty: 7 }))
  expect(await screen.findByText('This check was finished or discarded on another device.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a check that disappears from under the screen is announced', () => {
  open = aCheck([item('Toilet Bowl Gel', '5L', 3)])
  const view = render(page())
  expect(screen.queryByText('This check was finished or discarded on another device.')).toBeNull()
  open = null
  view.rerender(page())
  expect(screen.getByText('This check was finished or discarded on another device.')).toBeInTheDocument()
})

test('discarding here does not announce it as someone else\'s doing', async () => {
  open = aCheck([item('Neutral Floor Wash', '5L', 0)])
  const view = render(page())
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }))
  open = null
  view.rerender(page())
  expect(screen.queryByText('This check was finished or discarded on another device.')).toBeNull()
})

test('saving the stock level unchanged is a cancel, not a fix', async () => {
  show()
  const r = row('Neutral Floor Wash', '5L')
  await userEvent.click(within(r).getByRole('button', { name: /^incorrect/i }))
  await userEvent.click(within(r).getByRole('button', { name: 'Change stock level' }))
  await userEvent.keyboard('{Enter}')
  expect(m.setQty).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(within(r).getByRole('button', { name: 'Change stock level' })).toBeInTheDocument()
})

test('a stock list that failed to load says so instead of calling every product missing', () => {
  stock = undefined; stockError = true
  show()
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the stock list")
  expect(screen.queryByText(/Not found in the catalogue/)).toBeNull()
})

test('a listed product the catalogue has lost is on the record as not checked', async () => {
  stock = fullStock().filter((s) => !(s.product_name === 'Bin & Chute Wash' && s.size_code === '5L'))
  open = aCheck([item('Neutral Floor Wash', '5L', 0)])
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Finish check' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Finish check' }))
  const sent = m.finish.mock.calls[0][0].unchecked as { name: string; size: string }[]
  expect(sent).toHaveLength(61)
  // In shelf order: Bin & Chute Wash 5L is the fifteenth row, so the fourteenth unanswered.
  expect(sent[13]).toEqual({ name: 'Bin & Chute Wash', size: '5L' })
})
