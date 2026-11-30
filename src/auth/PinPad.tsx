import { useEffect } from 'react'

type Props = { onDigit: (d: string) => void; onDelete: () => void; disabled?: boolean }
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export function PinPad({ onDigit, onDelete, disabled }: Props) {
  // Office staff sign in at a desk with a keyboard in front of them; reaching
  // for the mouse to press four on-screen buttons is the slow way in. The pad
  // has nothing to focus and no field to type into, so the listener is on the
  // window and the pad is whichever one is on screen.
  useEffect(() => {
    if (disabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // e.key is the digit for both the number row and the numeric keypad.
      if (/^\d$/.test(e.key)) { e.preventDefault(); onDigit(e.key); return }
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); onDelete() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDigit, onDelete, disabled])

  // Clicking a pad button leaves it focused, so the next Enter or space would
  // press it again — a digit entered twice by someone who only typed it once.
  // Suppressing the mousedown keeps focus off the pad entirely.
  const keepFocusOff = (e: React.MouseEvent) => e.preventDefault()

  return (
    <div className="grid grid-cols-3 gap-3">
      {KEYS.map((k) => (
        <button key={k} type="button" name={k} disabled={disabled}
          onClick={() => onDigit(k)} onMouseDown={keepFocusOff}
          className="h-16 rounded-2xl bg-[var(--raised)] text-2xl font-semibold active:scale-95">
          {k}
        </button>
      ))}
      <span />
      <button type="button" name="0" disabled={disabled} onClick={() => onDigit('0')}
        onMouseDown={keepFocusOff}
        className="h-16 rounded-2xl bg-[var(--raised)] text-2xl font-semibold active:scale-95">0</button>
      <button type="button" aria-label="delete" disabled={disabled} onClick={onDelete}
        onMouseDown={keepFocusOff}
        className="h-16 rounded-2xl text-xl">⌫</button>
    </div>
  )
}
