type Props = { onDigit: (d: string) => void; onDelete: () => void; disabled?: boolean }
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export function PinPad({ onDigit, onDelete, disabled }: Props) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {KEYS.map((k) => (
        <button key={k} type="button" name={k} disabled={disabled}
          onClick={() => onDigit(k)}
          className="h-16 rounded-2xl bg-[var(--raised)] text-2xl font-semibold active:scale-95">
          {k}
        </button>
      ))}
      <span />
      <button type="button" name="0" disabled={disabled} onClick={() => onDigit('0')}
        className="h-16 rounded-2xl bg-[var(--raised)] text-2xl font-semibold active:scale-95">0</button>
      <button type="button" aria-label="delete" disabled={disabled} onClick={onDelete}
        className="h-16 rounded-2xl text-xl">⌫</button>
    </div>
  )
}
