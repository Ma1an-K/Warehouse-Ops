import { useEffect, useId, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import type { Range } from '../../lib/sales'

/**
 * Any other dates, behind a three-dot button beside the presets. Opens on Enter,
 * Space or a tap, puts the keyboard in the From field, and closes on Escape, a
 * tap outside, or Apply. Nothing is applied until Apply is pressed, so a
 * half-typed date never redraws the page.
 */
export function DateMenu({ range, min, max, onApply }: {
  /** The dates the page is showing now: where the fields start. */
  range: Range
  /** The first order on record, and today. */
  min?: string; max: string
  onApply: (range: Range) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Range>(range)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLInputElement>(null)

  const shut = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus() }

  useEffect(() => {
    if (!open) return
    first.current?.focus()
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const blank = !draft.from || !draft.to
  const backwards = !blank && draft.from > draft.to
  const apply = (next: Range) => { onApply(next); shut(true) }

  return (
    <div ref={box} className="relative shrink-0"
      onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); shut(true) } }}
      onBlur={(e) => { if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
      <button ref={button} type="button" className="sales-more" aria-label="Choose dates" aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => { if (!open) setDraft(range); setOpen((v) => !v) }}>
        <MoreHorizontal size={20} aria-hidden="true" />
      </button>
      {open && (
        <form id={id} role="dialog" aria-label="Choose dates" className="sales-menu"
          onSubmit={(e) => { e.preventDefault(); if (!blank && !backwards) apply(draft) }}>
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0">
              <span className="field-label block">From</span>
              <input ref={first} type="date" className="field field-sm w-full" value={draft.from} min={min} max={max}
                aria-invalid={backwards} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
            </label>
            <label className="block min-w-0">
              <span className="field-label block">To</span>
              <input type="date" className="field field-sm w-full" value={draft.to} min={min} max={max}
                aria-invalid={backwards} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
            </label>
          </div>
          {backwards && <p role="alert" className="mt-2 text-sm sales-down">From must be on or before To.</p>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {min
              ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => apply({ from: min, to: max })}>All time</button>
              : <span />}
            <button type="submit" className="btn btn-primary btn-sm" disabled={blank || backwards}>Apply</button>
          </div>
        </form>
      )}
    </div>
  )
}
