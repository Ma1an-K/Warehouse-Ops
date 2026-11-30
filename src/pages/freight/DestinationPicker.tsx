import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  fetchSuburbs, searchAddressBook, useAddressBook,
  type AddressBookEntry, type Destination, type Suburb,
} from '../../lib/freight'

const FALLBACK = 'Not in the address book — enter a suburb'
const MIN_CHARS = 3
const PAUSE_MS = 250

type Row =
  | { kind: 'address'; key: string; entry: AddressBookEntry }
  | { kind: 'suburb'; key: string; suburb: Suburb }
  | { kind: 'fallback'; key: string }

const place = (d: { suburb: string; state: string; postcode: string }) => `${d.suburb} ${d.state} ${d.postcode}`

function describe(d: Destination) {
  return d.source === 'address_book'
    ? [d.name, d.street, place(d)].filter(Boolean).join(', ')
    : place(d)
}

/**
 * Where the pallets are going: someone from the address book, or, for a
 * one-off, a suburb Freight broker 1 knows. Fully usable from the keyboard — the
 * listbox follows the input, and Enter never reaches a surrounding form.
 */
export function DestinationPicker({ value, onChange, autoFocus }: {
  value: Destination | null
  onChange: (d: Destination | null) => void
  autoFocus?: boolean
}) {
  const book = useAddressBook()
  const [mode, setMode] = useState<'address' | 'suburb'>('address')
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<number | null>(null)
  const [suburbs, setSuburbs] = useState<Suburb[]>([])
  const [suburbError, setSuburbError] = useState<string | null>(null)
  // The search text the suburbs on screen answer, so "no matches" waits for a reply.
  const [answered, setAnswered] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const refocus = useRef(false)
  const listId = useId()

  // Change removes the value, which mounts the input; focus it once it exists.
  useEffect(() => {
    if (value === null && refocus.current) {
      refocus.current = false
      input.current?.focus()
    }
  }, [value])

  // A suburb search waits for a pause in the typing, and only the latest
  // request may answer: a slow earlier reply must not replace newer results.
  useEffect(() => {
    if (mode !== 'suburb') return
    const q = text.trim()
    if (q.length < MIN_CHARS) {
      setSuburbs([])
      setSuburbError(null)
      return
    }
    let current = true
    const timer = setTimeout(async () => {
      try {
        const found = await fetchSuburbs(q)
        if (current) { setSuburbs(found); setSuburbError(null); setPicked(null); setAnswered(q) }
      } catch (e) {
        if (current) {
          setSuburbs([]); setSuburbError(e instanceof Error ? e.message : 'Suburb search failed.')
          setPicked(null); setAnswered(q)
        }
      }
    }, PAUSE_MS)
    return () => { current = false; clearTimeout(timer) }
  }, [mode, text])

  const rows = useMemo<Row[]>(() => {
    if (mode === 'suburb') {
      return suburbs.map((s, i) => ({ kind: 'suburb', key: `s${i}`, suburb: s }))
    }
    const matches = searchAddressBook(book.data ?? [], text)
    return [
      ...matches.map((entry): Row => ({ kind: 'address', key: `a${entry.id}`, entry })),
      { kind: 'fallback', key: 'fallback' },
    ]
  }, [mode, suburbs, book.data, text])

  // The first real match is highlighted until an arrow key says otherwise, so
  // typing then Enter picks it. A lone fallback row is never picked by accident.
  const active = picked ?? (rows[0] && rows[0].kind !== 'fallback' ? 0 : -1)

  if (value) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="field-label !mb-0">Deliver to</span>
        <span className="text-sm">{describe(value)}</span>
        <button type="button" className="btn btn-secondary btn-sm"
          onClick={() => { refocus.current = true; reset('address'); onChange(null) }}>
          Change
        </button>
      </div>
    )
  }

  function edit(next: string) {
    setText(next)
    setPicked(null)
  }

  function reset(next: 'address' | 'suburb') {
    setMode(next)
    setSuburbs([])
    setSuburbError(null)
    setAnswered(null)
    edit('')
  }

  function switchTo(next: 'address' | 'suburb') {
    reset(next)
    input.current?.focus()
  }

  // The component stays mounted after a pick, so clear what it was holding.
  function choose(d: Destination) {
    reset('address')
    onChange(d)
  }

  function pick(row: Row) {
    if (row.kind === 'fallback') return switchTo('suburb')
    if (row.kind === 'suburb') {
      const { suburb, state, postcode } = row.suburb
      return choose({ source: 'suburb', suburb, state, postcode })
    }
    const { id, name, street, suburb, state, postcode } = row.entry
    choose({ source: 'address_book', broker1_location_id: id, name, street, suburb, state, postcode })
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      // Never submit the order form from in here.
      e.preventDefault()
      if (rows[active]) pick(rows[active])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setPicked(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length)
    } else if (e.key === 'Escape') {
      edit('')
    }
  }

  const label = mode === 'address' ? 'Deliver to' : 'Suburb or postcode'
  const noSuburbs = mode === 'suburb' && answered === text.trim() && !suburbError && rows.length === 0

  return (
    <div>
      <label>
        <span className="field-label">{label}</span>
        <input
          ref={input} type="text" role="combobox" aria-label={label} aria-expanded={rows.length > 0}
          aria-controls={listId} aria-autocomplete="list" autoComplete="off" autoFocus={autoFocus}
          aria-activedescendant={rows[active] ? `${listId}-${rows[active].key}` : undefined}
          value={text} onChange={(e) => edit(e.target.value)} onKeyDown={onKeyDown}
          className="field w-full" />
      </label>

      {mode === 'address' && book.isLoading && <p className="muted mt-1 text-xs">Loading the address book…</p>}
      {mode === 'address' && book.error && <p className="muted mt-1 text-xs">{book.error.message}</p>}
      {suburbError && <p className="muted mt-1 text-xs">{suburbError}</p>}
      {noSuburbs && (
        <p className="muted mt-1 text-xs">No suburbs match yet.</p>
      )}

      <ul id={listId} role="listbox" aria-label={label}
        className="combo-list mt-1 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] empty:hidden">
        {rows.map((row, i) => (
          // The input keeps focus; a click must not blur it before it lands.
          <li key={row.key} id={`${listId}-${row.key}`} role="option" aria-selected={i === active}
            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(row)}
            className="combo-option cursor-pointer">
            {row.kind === 'address' && (
              <span>
                <span className="font-medium">{row.entry.name}</span>
                <span className="muted block text-xs">
                  {[row.entry.street, place(row.entry)].filter(Boolean).join(', ')}
                </span>
              </span>
            )}
            {row.kind === 'suburb' && place(row.suburb)}
            {row.kind === 'fallback' && <span className="muted">{FALLBACK}</span>}
          </li>
        ))}
      </ul>

      {mode === 'suburb' && (
        <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => switchTo('address')}>
          Back to the address book
        </button>
      )}
    </div>
  )
}
