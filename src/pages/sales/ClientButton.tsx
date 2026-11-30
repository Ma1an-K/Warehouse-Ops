import { toggle, type Selection } from './chartKit'

/** A client's name as the control that chooses it. The same button in every table. */
export function ClientButton({ id, name, selected, onSelect, className = '' }: { id: string; name: string; className?: string } & Selection) {
  const on = selected === id
  return (
    <button type="button" className={`sales-client ${className}`} aria-pressed={on}
      aria-label={`${name}. ${on ? 'Showing this client’s detail' : 'Show this client’s detail'}`}
      onClick={(e) => { e.stopPropagation(); onSelect(toggle(selected, id)) }}>
      {name}
    </button>
  )
}
