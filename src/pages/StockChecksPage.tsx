import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatMelbourneTime } from '../lib/payweek'
import { melbourneDay, summarise, usePastStockChecks, type CheckItem, type StockCheck } from '../lib/stockCheck'

const named = (i: CheckItem) => `${i.product_name} ${i.size_code}`
const who = (i: CheckItem) => `${i.checked_by_name ?? '—'}, ${formatMelbourneTime(i.checked_at)}`

function Block({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section aria-label={title} className="py-3">
      <h3 className="field-label mb-1">{title}</h3>
      {children}
      {note && <p className="mt-2 text-sm muted">{note}</p>}
    </section>
  )
}

function Detail({ check }: { check: StockCheck }) {
  const changed = check.items.filter((i) => i.qty_set !== null)
  const made = check.items.filter((i) => i.manufactured > 0)
  const correct = check.items.filter((i) => i.result === 'correct')
  const missed = check.unchecked ?? []
  return (
    <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] px-3">
      {changed.length > 0 && (
        <Block title="Changed">
          <ul className="space-y-1">
            {changed.map((i) => (
              <li key={named(i)} className="flex flex-wrap items-baseline gap-x-3">
                <span className="flex-1">{named(i)}</span>
                <span className="num font-semibold">{i.qty_seen} → {i.qty_set}</span>
                <span className="w-28 text-right text-sm muted">{who(i)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {made.length > 0 && (
        <Block title="Manufactured"
          note="These are the figures entered during the check. A run corrected later on the Made page shows its corrected figure there.">
          <ul className="space-y-1">
            {made.map((i) => (
              <li key={named(i)} className="flex flex-wrap items-baseline gap-x-3">
                <span className="flex-1">{named(i)}</span>
                <span className="num font-semibold">{i.manufactured} boxes</span>
                <span className="w-28 text-right text-sm muted">{who(i)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {correct.length > 0 && (
        <Block title="Correct"><p className="text-sm">{correct.map(named).join(' · ')}</p></Block>
      )}
      {missed.length > 0 && (
        <Block title="Not checked"><p className="text-sm">{missed.map((x) => `${x.name} ${x.size}`).join(' · ')}</p></Block>
      )}
    </div>
  )
}

function Card({ check }: { check: StockCheck }) {
  const [open, setOpen] = useState(false)
  const s = summarise(check)
  return (
    <article className="card">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-3 text-left">
        <span className="font-medium">{melbourneDay(check.finished_at ?? check.started_at, true)}</span>
        <span className="muted">{check.finished_by_name ?? '—'}</span>
        <span className="ml-auto text-sm muted">
          {s.checked} checked · {s.changed} changed · {s.manufactured} manufactured
          {s.unchecked > 0 && ` · ${s.unchecked} not checked`}
          <span aria-hidden="true"> {open ? '▾' : '▸'}</span>
        </span>
      </button>
      {open && <Detail check={check} />}
    </article>
  )
}

export function StockChecksPage() {
  const { data: checks, isLoading } = usePastStockChecks()
  return (
    <div className="pb-8">
      <div className="page-head">
        <div className="flex items-center gap-3">
          <h1 className="page-title">Past checks</h1>
          <Link to="/stock/check" className="btn btn-ghost btn-sm ml-auto">Back to stock check</Link>
        </div>
      </div>
      <div className="space-y-2 p-4">
        {isLoading ? <p className="muted">Loading…</p>
          : (checks ?? []).length === 0 ? <p className="muted">No stock checks have been finished yet.</p>
          : checks!.map((c) => <Card key={c.id} check={c} />)}
      </div>
    </div>
  )
}
