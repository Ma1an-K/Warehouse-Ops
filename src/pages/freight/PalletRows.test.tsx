import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { applyEdit, emptyPallet, fromPallets, knownPalletKg, PalletRows, toPallets, type PalletDraft } from './PalletRows'
import { MAX_PALLETS } from '../../lib/freight'

const row = (weight: string, over: Partial<PalletDraft> = {}): PalletDraft => ({
  type: 'plain', length_cm: '120', width_cm: '100', height_cm: '150', pallet_kg: '10', weight_kg: weight, ...over,
})

// Two rows carry 10 kg of pallet each, so 280 kg of goods should come to 300 kg.
const STATUS = 'Pallets add up to 280 kg; the items and empty pallets come to 300 kg (20 kg under).'

test('one prefilled row shows the weight, is editable, and has no remove button or warning', async () => {
  const onChange = vi.fn()
  render(<PalletRows rows={[emptyPallet(300)]} onChange={onChange} orderWeightKg={300} showErrors={false} />)
  const weight = screen.getByLabelText('Pallet 1 weight in kg')
  expect(weight).toHaveValue(300)
  await userEvent.type(weight, '5')
  expect(onChange).toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /Remove pallet/ })).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})

test('Add pallet appends an empty row, and Remove pallet 2 takes it away', async () => {
  const onChange = vi.fn()
  const first = emptyPallet(300)
  const { rerender } = render(<PalletRows rows={[first]} onChange={onChange} orderWeightKg={300} showErrors={false} />)
  await userEvent.click(screen.getByRole('button', { name: 'Add pallet' }))
  const added = onChange.mock.calls[0][0] as PalletDraft[]
  expect(added).toHaveLength(2)
  expect(added[0]).toEqual(first)
  expect(added[1].weight_kg).toBe('')

  rerender(<PalletRows rows={added} onChange={onChange} orderWeightKg={300} showErrors={false} />)
  await userEvent.click(screen.getByRole('button', { name: 'Remove pallet 2' }))
  expect(onChange).toHaveBeenLastCalledWith([first])
})

test('Add pallet moves focus to the new row\'s length', async () => {
  function Host() {
    const [rows, setRows] = useState([emptyPallet(300)])
    return <PalletRows rows={rows} onChange={setRows} orderWeightKg={300} showErrors={false} />
  }
  render(<Host />)
  await userEvent.click(screen.getByRole('button', { name: 'Add pallet' }))
  expect(screen.getByLabelText('Pallet 2 length in cm')).toHaveFocus()
})

test('the type select offers Plain and Chep and reports a change', async () => {
  const onChange = vi.fn()
  render(<PalletRows rows={[emptyPallet(300)]} onChange={onChange} orderWeightKg={300} showErrors={false} />)
  await userEvent.selectOptions(screen.getByLabelText('Pallet 1 type'), 'chep')
  expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ type: 'chep' })])
  expect(screen.getByRole('option', { name: 'Plain' })).toBeInTheDocument()
})

test('a mismatch against the order weight is a status line, never a block', () => {
  const props = { onChange: vi.fn(), orderWeightKg: 280, showErrors: false }
  const { rerender } = render(<PalletRows rows={[row('200'), row('80')]} {...props} />)
  expect(screen.getByRole('status')).toHaveTextContent(STATUS)

  rerender(<PalletRows rows={[row('200'), row('100.4')]} {...props} />)
  expect(screen.queryByRole('status')).toBeNull()

  rerender(<PalletRows rows={[row('200'), row('120')]} {...props} />)
  expect(screen.getByRole('status')).toHaveTextContent('Pallets add up to 320 kg; the items and empty pallets come to 300 kg (20 kg over).')
})

test('no warning while any weight is blank', () => {
  const { rerender } = render(<PalletRows rows={[row('200'), row('')]} onChange={vi.fn()} orderWeightKg={300} showErrors={false} />)
  expect(screen.queryByRole('status')).toBeNull()
  rerender(<PalletRows rows={[row('200'), row('80', { pallet_kg: '' })]} onChange={vi.fn()} orderWeightKg={300} showErrors={false} />)
  expect(screen.queryByRole('status')).toBeNull()
})

test('toPallets turns good rows into numbers and refuses blank, zero, negative or non-numeric ones', () => {
  expect(toPallets([row('200'), row('80.5', { type: 'chep' })])).toEqual([
    { type: 'plain', length_cm: 120, width_cm: 100, height_cm: 150, pallet_kg: 10, weight_kg: 200 },
    { type: 'chep', length_cm: 120, width_cm: 100, height_cm: 150, pallet_kg: 10, weight_kg: 80.5 },
  ])
  // An odd-sized pallet with no weight of its own is not ready to quote.
  expect(toPallets([row('200', { pallet_kg: '' })])).toBeNull()
  expect(toPallets([row('200', { pallet_kg: '0' })])).toBeNull()
  expect(toPallets([row('200', { height_cm: '' })])).toBeNull()
  expect(toPallets([row('200', { length_cm: '0' })])).toBeNull()
  expect(toPallets([row('-5')])).toBeNull()
  expect(toPallets([row('abc')])).toBeNull()
  expect(toPallets([row('200'), row('-5')])).toBeNull()
})

test('fromPallets is the inverse of toPallets', () => {
  const pallets = [{ type: 'chep' as const, length_cm: 120, width_cm: 100, height_cm: 150, pallet_kg: 10, weight_kg: 80.5 }]
  expect(fromPallets(pallets, 300)).toEqual([row('80.5', { type: 'chep' })])
  expect(toPallets(fromPallets(pallets, 300))).toEqual(pallets)
})

test('showErrors marks exactly the bad inputs', () => {
  const rows = [row('200'), row('-5', { height_cm: '', length_cm: '0', width_cm: 'abc' })]
  const { rerender } = render(<PalletRows rows={rows} onChange={vi.fn()} orderWeightKg={300} showErrors={false} />)
  expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0)

  rerender(<PalletRows rows={rows} onChange={vi.fn()} orderWeightKg={300} showErrors />)
  const bad = Array.from(document.querySelectorAll('[aria-invalid="true"]')).map((el) => el.getAttribute('aria-label'))
  expect(bad.sort()).toEqual([
    'Pallet 2 height in cm', 'Pallet 2 length in cm', 'Pallet 2 weight in kg', 'Pallet 2 width in cm',
  ])
})

test('at the maximum number of pallets there is no Add pallet button', () => {
  const rows = Array.from({ length: MAX_PALLETS }, () => row('10'))
  render(<PalletRows rows={rows} onChange={vi.fn()} orderWeightKg={200} showErrors={false} />)
  expect(screen.queryByRole('button', { name: 'Add pallet' })).toBeNull()
  expect(screen.getAllByRole('button', { name: /Remove pallet/ })).toHaveLength(MAX_PALLETS - 1)
})

test('the three known footprints carry their own weight, either way round; anything else is blank', () => {
  expect(knownPalletKg('117', '117')).toBe(20)
  expect(knownPalletKg('120', '80')).toBe(15)
  expect(knownPalletKg('80', '120')).toBe(15)
  expect(knownPalletKg('90', '65')).toBe(5)
  expect(knownPalletKg('120', '100')).toBeNull()
  expect(knownPalletKg('117', '')).toBeNull()
})

test('a known size fills in the empty pallet and adds it to the goods; leaving that size takes both back', () => {
  const start = emptyPallet(300)
  const sized = applyEdit(applyEdit(start, { length_cm: '117' }, 300, true), { width_cm: '117' }, 300, true)
  expect(sized).toMatchObject({ pallet_kg: '20', weight_kg: '320' })
  expect(applyEdit(sized, { width_cm: '100' }, 300, true)).toMatchObject({ pallet_kg: '', weight_kg: '300' })
})

test('a typed pallet weight survives a size change, and a typed total is never overwritten', () => {
  const odd = applyEdit({ ...emptyPallet(300), length_cm: '100', width_cm: '100' }, { pallet_kg: '12' }, 300, true)
  expect(odd).toMatchObject({ pallet_kg: '12', weight_kg: '312' })
  expect(applyEdit(odd, { length_cm: '110' }, 300, true).pallet_kg).toBe('12')

  const typed = { ...emptyPallet(300), weight_kg: '333' }
  expect(applyEdit(applyEdit(typed, { length_cm: '117' }, 300, true), { width_cm: '117' }, 300, true)).toMatchObject({ pallet_kg: '20', weight_kg: '333' })
})

test('with several pallets the totals are left to whoever is typing', () => {
  const r = applyEdit({ ...emptyPallet(), length_cm: '120' }, { width_cm: '80' }, 300, false)
  expect(r).toMatchObject({ pallet_kg: '15', weight_kg: '' })
})

test('a quote saved before pallets had a weight fills in a known size and asks for the rest', () => {
  const old = { type: 'plain' as const, height_cm: 80, weight_kg: 315 }
  expect(fromPallets([{ ...old, length_cm: 117, width_cm: 117 }], 300)[0].pallet_kg).toBe('20')
  expect(fromPallets([{ ...old, length_cm: 100, width_cm: 100 }], 300)[0].pallet_kg).toBe('')
})

// The warehouse measures sizes only; the quote form opens with their rows and estimates the weights.
test("a warehouse row's weight is the goods plus the usual empty-pallet weight for its size", () => {
  expect(fromPallets([{ type: 'chep', length_cm: 117, width_cm: 117, height_cm: 140 }], 300))
    .toEqual([{ type: 'chep', length_cm: '117', width_cm: '117', height_cm: '140', pallet_kg: '20', weight_kg: '320' }])
})

test('the estimate then follows the empty pallet on a one-pallet order, as a typed one would', () => {
  const [r] = fromPallets([{ type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 }], 300)
  expect(applyEdit(r, { length_cm: '120', width_cm: '80' }, 300, true)).toMatchObject({ pallet_kg: '15', weight_kg: '315' })
})

test('with several warehouse rows the goods are shared evenly, each with its own empty pallet', () => {
  const rows = fromPallets([
    { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 },
    { type: 'plain', length_cm: 80, width_cm: 120, height_cm: 90 },
    { type: 'plain', length_cm: 100, width_cm: 100, height_cm: 90 },
  ], 301)
  expect(rows.map((r) => [r.pallet_kg, r.weight_kg])).toEqual([['20', '120.3'], ['15', '115.3'], ['', '100.3']])
})

test("a weight the Freight manager saved is kept, and a row's missing size stays blank", () => {
  const [r] = fromPallets([{ type: 'plain', length_cm: 117, width_cm: 117, pallet_kg: 25, weight_kg: 410 }], 300)
  expect(r).toMatchObject({ height_cm: '', pallet_kg: '25', weight_kg: '410' })
})

test('the weight of the items on the order is shown and cannot be typed over', () => {
  render(<PalletRows rows={[emptyPallet(300)]} onChange={vi.fn()} orderWeightKg={300} showErrors={false} />)
  const items = screen.getByLabelText('Weight of the items on the order in kg')
  expect(items).toHaveValue(300)
  expect(items).toHaveAttribute('readonly')
})
