import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { MeasureDialog } from './MeasureDialog'

const open = (over: Partial<React.ComponentProps<typeof MeasureDialog>> = {}) => {
  const props = { title: 'Measure pallets', customer: 'Acme', initial: [], onSave: vi.fn(), onCancel: vi.fn(), ...over }
  render(<MeasureDialog {...props} />)
  return props
}

test('starts with one empty row, focused on its length, and asks for no weight', () => {
  open()
  expect(screen.getByLabelText('Pallet 1 length in cm')).toHaveFocus()
  for (const f of ['length', 'width', 'height']) expect(screen.getByLabelText(`Pallet 1 ${f} in cm`)).toHaveValue('')
  expect(screen.getByLabelText('Pallet 1 type')).toHaveValue('plain')
  expect(screen.queryByLabelText(/weight|kg/i)).toBeNull()
})

test('sizes bring up a number keypad', () => {
  open()
  expect(screen.getByLabelText('Pallet 1 height in cm')).toHaveAttribute('inputmode', 'decimal')
})

test('is filled in by keyboard alone: Tab through the row, Enter saves', async () => {
  const { onSave } = open()
  await userEvent.keyboard('117{Tab}117{Tab}140{Enter}')
  expect(onSave).toHaveBeenCalledWith([{ type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 }])
})

test('several pallets, one of them Chep; Add pallet moves to the new row', async () => {
  const { onSave } = open()
  await userEvent.keyboard('117{Tab}117{Tab}140')
  await userEvent.click(screen.getByRole('button', { name: 'Add pallet' }))
  expect(screen.getByLabelText('Pallet 2 length in cm')).toHaveFocus()
  await userEvent.keyboard('120{Tab}80{Tab}90')
  await userEvent.selectOptions(screen.getByLabelText('Pallet 2 type'), 'chep')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith([
    { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140 },
    { type: 'chep', length_cm: 120, width_cm: 80, height_cm: 90 },
  ])
})

test('will not save a row missing a size, and marks it', async () => {
  const { onSave } = open({ onLater: vi.fn() })
  await userEvent.keyboard('117{Tab}{Tab}140{Enter}')
  expect(onSave).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent("Fill in every pallet's length, width and height, or choose Measure later.")
  expect(screen.getByLabelText('Pallet 1 width in cm')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Pallet 1 length in cm')).not.toHaveAttribute('aria-invalid')
})

test('a row can be removed, but never the last one', async () => {
  open({ initial: [{ type: 'plain', length_cm: 1, width_cm: 1, height_cm: 1 }, { type: 'chep', length_cm: 2, width_cm: 2, height_cm: 2 }] })
  await userEvent.click(screen.getByRole('button', { name: 'Remove pallet 1' }))
  expect(screen.getByLabelText('Pallet 1 type')).toHaveValue('chep')
  expect(screen.queryByRole('button', { name: /remove pallet/i })).toBeNull()
})

test("opens with the saved rows to correct, keeping the Freight manager's weights only for an unchanged footprint", async () => {
  const { onSave } = open({ initial: [
    { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 140, pallet_kg: 20, weight_kg: 400 },
    { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 100, pallet_kg: 20, weight_kg: 300 },
  ] })
  expect(screen.getByLabelText('Pallet 1 height in cm')).toHaveValue('140')
  await userEvent.clear(screen.getByLabelText('Pallet 1 height in cm'))
  await userEvent.type(screen.getByLabelText('Pallet 1 height in cm'), '150')
  await userEvent.clear(screen.getByLabelText('Pallet 2 width in cm'))
  await userEvent.type(screen.getByLabelText('Pallet 2 width in cm'), '80')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(onSave).toHaveBeenCalledWith([
    { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 150, pallet_kg: 20, weight_kg: 400 },
    { type: 'plain', length_cm: 117, width_cm: 80, height_cm: 100 },
  ])
})

test('Measure later, No pallet and Cancel show only where offered, and Escape cancels', async () => {
  const onLater = vi.fn(), onNoPallet = vi.fn()
  const { onCancel } = open({ onLater, onNoPallet })
  await userEvent.click(screen.getByRole('button', { name: 'Measure later' }))
  expect(onLater).toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'No pallet' }))
  expect(onNoPallet).toHaveBeenCalled()
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalled()
})

test('neither Measure later nor No pallet unless offered', () => {
  open()
  expect(screen.queryByRole('button', { name: 'Measure later' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'No pallet' })).toBeNull()
})
