import { useEffect, useRef, useState } from 'react'

export type SelectOption = { value: string; label: string; colour?: string | null }

/**
 * A select you can search. The catalogue runs to forty-odd products, which a
 * native <select> turns into a scroll on a phone with no way to jump — so the
 * list is filtered by typing and given room to breathe (44px rows, a panel that
 * scrolls on its own).
 */
export function SearchSelect({
  label, value, options, onChange, placeholder = 'Search…', emptyLabel = 'Select…', disabled,
}: {
  label: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  emptyLabel?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    search.current?.focus()
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const q = query.trim().toLowerCase()
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  const selected = options.find((o) => o.value === value)

  function choose(v: string) {
    onChange(v)
    setOpen(false)
    setQuery('')
  }

  return (
    <div ref={root} className="relative" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>
      <button
        type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
        disabled={disabled} onClick={() => setOpen((o) => !o)}
        className="field flex w-full items-center gap-2 text-left disabled:opacity-45">
        {selected?.colour && (
          <span className="swatch" aria-hidden="true" style={{ background: selected.colour }} />
        )}
        <span className={`flex-1 truncate ${selected ? '' : 'muted'}`}>{selected?.label ?? emptyLabel}</span>
        <span aria-hidden="true" className="muted">▾</span>
      </button>

      {open && (
        <div className="combo-panel">
          <div className="border-b border-[var(--line)] p-2">
            <input
              ref={search} type="search" aria-label={`search ${label}`} placeholder={placeholder}
              value={query} onChange={(e) => setQuery(e.target.value)}
              className="field w-full" />
          </div>
          <ul className="combo-list" role="listbox" aria-label={label}>
            {shown.length === 0 && <li className="px-3 py-3 text-sm muted">No matches.</li>}
            {shown.map((o) => (
              <li key={o.value} role="none">
                <button type="button" role="option" aria-selected={o.value === value}
                  onClick={() => choose(o.value)} className="combo-option">
                  {o.colour
                    ? <span className="swatch" aria-hidden="true" style={{ background: o.colour }} />
                    : <span className="swatch" aria-hidden="true" />}
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
