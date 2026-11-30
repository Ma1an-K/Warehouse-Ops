import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PinPad } from './PinPad'

// Office staff sign in at a desk, with a keyboard in front of them. Making them
// reach for the mouse to press nine on-screen buttons is the slow way in.
test('the number keys enter digits', async () => {
  const onDigit = vi.fn()
  render(<PinPad onDigit={onDigit} onDelete={vi.fn()} />)
  await userEvent.keyboard('0904')
  expect(onDigit.mock.calls.map(([d]) => d)).toEqual(['0', '9', '0', '4'])
})

// The numeric keypad is how anyone types a PIN one-handed. It sends the same
// e.key as the number row, under a different e.code — so the pad must read the
// key and not the code. (user-event has no numpad in its map; this is the event
// a browser actually dispatches.)
test('the numeric keypad enters digits too', () => {
  const onDigit = vi.fn()
  render(<PinPad onDigit={onDigit} onDelete={vi.fn()} />)
  fireEvent.keyDown(window, { key: '7', code: 'Numpad7' })
  fireEvent.keyDown(window, { key: '2', code: 'Numpad2' })
  expect(onDigit.mock.calls.map(([d]) => d)).toEqual(['7', '2'])
})

test('backspace deletes', async () => {
  const onDelete = vi.fn()
  render(<PinPad onDigit={vi.fn()} onDelete={onDelete} />)
  await userEvent.keyboard('{Backspace}')
  expect(onDelete).toHaveBeenCalledTimes(1)
})

test('letters and shortcuts are ignored', async () => {
  const onDigit = vi.fn()
  const onDelete = vi.fn()
  render(<PinPad onDigit={onDigit} onDelete={onDelete} />)
  await userEvent.keyboard('a{Enter}{Control>}1{/Control}')
  expect(onDigit).not.toHaveBeenCalled()
  expect(onDelete).not.toHaveBeenCalled()
})

// While the login request is in flight the buttons go grey; the keyboard has to
// go quiet with them, or a second PIN is half-typed over the top of the first.
test('the keyboard is quiet while the pad is disabled', async () => {
  const onDigit = vi.fn()
  render(<PinPad onDigit={onDigit} onDelete={vi.fn()} disabled />)
  await userEvent.keyboard('1')
  expect(onDigit).not.toHaveBeenCalled()
})

// A key press must not also "press" whichever pad button the browser left
// focused after the last click — that would enter the digit twice.
test('a focused pad button does not double up on the key press', async () => {
  const onDigit = vi.fn()
  render(<PinPad onDigit={onDigit} onDelete={vi.fn()} />)
  await userEvent.click(screen.getByRole('button', { name: '5' }))
  onDigit.mockClear()
  await userEvent.keyboard('{Enter}')
  expect(onDigit).not.toHaveBeenCalled()
})
