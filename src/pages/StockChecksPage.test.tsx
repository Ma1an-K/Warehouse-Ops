import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { StockChecksPage } from './StockChecksPage'
import type { CheckItem, StockCheck } from '../lib/stockCheck'

let past: StockCheck[] = []
vi.mock('../lib/stockCheck', async (orig) => ({
  ...(await orig<typeof import('../lib/stockCheck')>()),
  usePastStockChecks: () => ({ data: past, isLoading: false }),
}))

const item = (name: string, position: number, over: Partial<CheckItem> = {}): CheckItem => ({
  product_id: name, size_code: '5L', position, result: 'correct', qty_seen: 5, qty_set: null, manufactured: 0,
  checked_by_name: 'Sam', checked_at: '2026-11-08T23:05:00Z', product_name: name, ...over,
})
const check = (id: string, finished_at: string, items: CheckItem[], unchecked: StockCheck['unchecked'] = []): StockCheck => ({
  id, started_by_name: 'Sam', started_at: finished_at, finished_by_name: 'Sam', finished_at, unchecked, items,
})
const show = () => render(<MemoryRouter><StockChecksPage /></MemoryRouter>)

const mixed = () => check('new', '2026-11-08T23:30:00Z', [
  item('Toilet Bowl Gel', 3, { result: 'incorrect', manufactured: 4 }),
  item('Neutral Floor Wash', 0),
  item('Carpet Extraction', 1, { result: 'incorrect', qty_set: 7 }),
], [{ name: 'Bin & Chute Wash', size: '5L' }, { name: 'Redgum Floor', size: '5L' }])

test('lists finished checks newest first with a one-line summary', () => {
  past = [mixed(), check('old', '2026-11-01T23:30:00Z', [item('Neutral Floor Wash', 0)])]
  show()
  const cards = screen.getAllByRole('article')
  expect(cards[0]).toHaveTextContent('Mon 9 Nov 2026')
  expect(cards[0]).toHaveTextContent('Sam')
  expect(cards[0]).toHaveTextContent('3 checked · 1 changed · 1 manufactured · 2 not checked')
  expect(cards[1]).toHaveTextContent('Mon 2 Nov 2026')
  expect(cards[1]).toHaveTextContent('1 checked · 0 changed · 0 manufactured')
  expect(cards[1]).not.toHaveTextContent('not checked')
})

test('opening a check shows what changed, what was made, what was right and what was missed', async () => {
  past = [mixed()]
  show()
  const card = screen.getByRole('article')
  expect(within(card).queryByText('Changed')).toBeNull()
  await userEvent.click(within(card).getByRole('button', { expanded: false }))

  const block = (name: string) => within(card).getByRole('region', { name })
  expect(block('Changed')).toHaveTextContent('Carpet Extraction 5L')
  expect(block('Changed')).toHaveTextContent('5 → 7')
  // 23:05 UTC is 10:05 the next morning in Melbourne.
  expect(block('Changed')).toHaveTextContent('Sam, 10:05')
  expect(block('Manufactured')).toHaveTextContent('Toilet Bowl Gel 5L')
  expect(block('Manufactured')).toHaveTextContent('4 boxes')
  expect(block('Manufactured')).toHaveTextContent(
    'These are the figures entered during the check. A run corrected later on the Made page shows its corrected figure there.')
  expect(block('Correct')).toHaveTextContent('Neutral Floor Wash 5L')
  expect(block('Not checked')).toHaveTextContent('Bin & Chute Wash 5L')
  expect(block('Not checked')).toHaveTextContent('Redgum Floor 5L')
})

test('a row both changed and manufactured is in both blocks', async () => {
  past = [check('both', '2026-11-08T23:30:00Z', [item('Multi-Purpose Base', 9, { result: 'incorrect', qty_set: 9, manufactured: 2 })])]
  show()
  await userEvent.click(screen.getByRole('button', { expanded: false }))
  expect(screen.getByRole('region', { name: 'Changed' })).toHaveTextContent('Multi-Purpose Base 5L')
  expect(screen.getByRole('region', { name: 'Manufactured' })).toHaveTextContent('Multi-Purpose Base 5L')
})

test('blocks with nothing in them are left out', async () => {
  past = [check('ok', '2026-11-08T23:30:00Z', [item('Neutral Floor Wash', 0)])]
  show()
  await userEvent.click(screen.getByRole('button', { expanded: false }))
  expect(screen.getByRole('region', { name: 'Correct' })).toBeInTheDocument()
  for (const name of ['Changed', 'Manufactured', 'Not checked']) expect(screen.queryByRole('region', { name })).toBeNull()
})

test('says so when there are none', () => {
  past = []
  show()
  expect(screen.getByText('No stock checks have been finished yet.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /back to stock check/i })).toHaveAttribute('href', '/stock/check')
})
