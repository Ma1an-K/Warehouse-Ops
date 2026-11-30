import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  attachChoices, CHECK_FAILED, consignmentParts, health, SYNC_COPY, unmatchedRecent, useCheckNow, useConfirmConsignment,
  useDismissConsignment, useFreightSync, type CheckResult, type StoredConsignment,
} from '../lib/freightSync'
import { useOrders, type Order } from '../lib/orders'
import type { RpcResult } from '../lib/rpc'
import { ConfirmDialog } from './ConfirmDialog'
import { answerWith, CONFIRM_MESSAGES, GONE, nameOf, pickNames, sendOutQuestion, SIGNED_OUT } from './consignmentAnswers'

// The health line reads the clock this often, so it turns stale with no refetch.
const TICK_MS = 30_000
// How long "Check now" says how it went; an error stays until the next press.
const OUTCOME_MS = 8_000
const DISMISS_MESSAGES: Record<string, string> = {
  // Matched, or dismissed by someone else, since this list was read.
  BAD_STATE: 'It is no longer waiting to be matched.',
  NOT_FOUND: GONE,
  FORBIDDEN: SIGNED_OUT,
}
// 44px tall for a thumb, a step smaller in type than the page's body, as on the marks.
const BTN = 'btn min-h-[44px] px-3 text-[0.8125rem]'

const keyOf = (c: StoredConsignment) => `${c.carrier}:${c.carrier_id}`

function useNow(everyMs: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return now
}

function checkedText(r: CheckResult): string {
  if (r.status === 'busy') return 'A check is already running. Its results will show when it finishes.'
  const c = r.counts
  if (!c) return 'Checked Freight broker 1.'
  return `Checked: ${c.seen} read from Freight broker 1 · ${c.moved} booked or sent out · ${c.marked} to check · ${c.unmatched} not matched`
}

/**
 * The Freight broker 1 sync on the Booked tab: when it last checked (a warning once
 * no run has succeeded for 30 minutes in business hours), "Check now", and the
 * consignments of the last 7 days it could not match, each of which can be
 * attached to an open order or dismissed.
 */
export function FreightSyncPanel() {
  const sync = useFreightSync()
  // Like the marks, only a good read counts: while it loads, or once a read has failed, the line says so.
  const data = sync.isSuccess ? sync.data : undefined
  const now = useNow(TICK_MS)
  const { data: wrapped } = useOrders('wrapped')
  const { data: booked } = useOrders('booked')
  const open = [...(wrapped ?? []), ...(booked ?? [])]
  const check = useCheckNow()
  const [outcome, setOutcome] = useState<{ error: boolean; text: string } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const answered = useRef(new Set<string>())
  const headId = useId()

  const line = data ? health(data, now)
    : sync.isPending ? { text: 'Freight broker 1: loading…', warning: false }
    : { text: "Couldn't load when Freight broker 1 was last checked", warning: true }
  const list = data ? unmatchedRecent(data, now) : []
  const listKeys = list.map(keyOf).join(' ')

  useEffect(() => {
    if (!outcome || outcome.error) return
    const id = setTimeout(() => setOutcome(null), OUTCOME_MS)
    return () => clearTimeout(id)
  }, [outcome])

  // A row someone answered goes when the refetch lands, taking the focus with
  // it; a keyboard then carries on from the heading, not the top of the page.
  useEffect(() => {
    const present = new Set(listKeys.split(' '))
    let gone = false
    for (const k of answered.current) if (!present.has(k)) { answered.current.delete(k); gone = true }
    if (gone && (document.activeElement == null || document.activeElement === document.body)) heading.current?.focus()
  }, [listKeys])

  async function checkNow() {
    setOutcome(null)
    try {
      setOutcome({ error: false, text: checkedText(await check.mutateAsync()) })
    } catch (e) {
      setOutcome({ error: true, text: e instanceof Error && e.message ? e.message : CHECK_FAILED })
    }
  }

  return (
    <section aria-label="Freight broker 1" className="card mb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
        <p className={`flex min-w-0 flex-1 basis-48 items-start gap-1.5 text-[0.8125rem] ${line.warning ? 'font-medium text-[var(--warn)]' : 'muted'}`}>
          {line.warning && <AlertTriangle role="img" aria-label="Warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 break-words">{line.text}</span>
        </p>
        <button type="button" disabled={check.isPending} onClick={checkNow} className={`${BTN} btn-secondary shrink-0`}>
          {check.isPending && <span aria-hidden="true" className="spinner" />}
          {SYNC_COPY.checkNow}
        </button>
      </div>
      {/* Always there, so a screen reader announces what lands in it. */}
      <div role="status">
        {outcome && !outcome.error && <p className="break-words px-3 pb-2 text-[0.8125rem] text-[var(--ink-soft)]">{outcome.text}</p>}
      </div>
      {outcome?.error && <p role="alert" className="break-words px-3 pb-2 text-[0.8125rem] text-[var(--danger)]">{outcome.text}</p>}

      {data && (
        <div className="border-t border-[var(--line)] px-3 pt-2">
          <div className="flex min-h-[1.5rem] items-center justify-between gap-2 pb-2">
            <h2 id={headId} ref={heading} tabIndex={-1} className="section-label">{SYNC_COPY.unmatched}</h2>
            {list.length > 0
              ? <span className="badge badge-count">{list.length}</span>
              : <span className="text-xs muted">None</span>}
          </div>
          {list.length > 0 && (
            <ul aria-labelledby={headId} className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {list.map((c) => (
                <UnmatchedRow key={keyOf(c)} consignment={c} orders={open} onAnswered={() => answered.current.add(keyOf(c))} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * One consignment the sync could not match: who it is for, where, its
 * references, load and status. "Attach to an order" offers the open orders,
 * most likely first; once Freight broker 1 shows the goods picked up, attaching sends
 * the order out, which can't be undone, so it asks first. "Dismiss" only hides
 * it. The buttons lock while an answer saves and stay locked once it has,
 * until the refetch takes the row away.
 */
function UnmatchedRow({ consignment: c, orders, onAnswered }: {
  consignment: StoredConsignment
  /** The open Wrapped and Booked orders, to attach it to. */
  orders: Order[]
  onAnswered: () => void
}) {
  const confirm = useConfirmConsignment()
  const dismiss = useDismissConsignment()
  const [picking, setPicking] = useState(false)
  const [choice, setChoice] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const attachButton = useRef<HTMLButtonElement>(null)
  const id = useId()
  const ids = { title: `${id}-title`, picker: `${id}-picker`, select: `${id}-select` }
  const busy = confirm.isPending || dismiss.isPending || confirm.data?.ok === true || dismiss.data?.ok === true
  const key = { carrier: c.carrier, carrier_id: c.carrier_id }
  const { place, load, booked } = consignmentParts(c)
  const refs = [c.ref1, c.ref2, c.ref3].map((r) => r.trim()).filter(Boolean)
  const choices = picking ? attachChoices(c, orders) : []
  // Named so no two options read the same; the question names the one chosen the same way.
  const names = pickNames(choices.map((o) => o.id), orders)
  const named = (id: string) => names.get(id) ?? nameOf(id, orders)

  async function answer(send: () => Promise<RpcResult>, messages: Record<string, string>) {
    setError(null)
    const message = await answerWith(send, messages)
    setError(message)
    if (message == null) onAnswered()
  }
  const attach = () => answer(() => confirm.mutateAsync({ consignment: key, orderIds: [choice] }), CONFIRM_MESSAGES)
  // Back to Attach: after Cancel, or after a refusal the row now explains.
  const closeAsk = () => { setAsking(false); attachButton.current?.focus() }

  return (
    <li className="py-2.5">
      <div className="flex items-start justify-between gap-2">
        <p id={ids.title} className="min-w-0 break-words font-medium">{c.to_name.trim() || c.number}</p>
        <span className="badge badge-neutral shrink-0">{c.status_name}</span>
      </div>
      <div className="text-[0.8125rem] text-[var(--ink-soft)]">
        {(place || load) && <p className="break-words">{[place, load].filter(Boolean).join(' · ')}</p>}
        {refs.length > 0 && <p className="break-words">{`Refs: ${refs.join(' · ')}`}</p>}
        <p className="break-words text-xs muted">{[c.number, booked ? `booked ${booked}` : ''].filter(Boolean).join(' · ')}</p>
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy} aria-expanded={picking} aria-controls={ids.picker} aria-describedby={ids.title}
          className={`${BTN} btn-secondary`} onClick={() => setPicking((p) => !p)}>
          Attach to an order<span aria-hidden="true" className="muted">{picking ? '▾' : '▸'}</span>
        </button>
        <button type="button" disabled={busy} aria-describedby={ids.title} className={`${BTN} btn-plain`}
          onClick={() => answer(() => dismiss.mutateAsync({ consignment: key }), DISMISS_MESSAGES)}>
          Dismiss
        </button>
      </div>

      {picking && (
        <div id={ids.picker} className="mt-2">
          {orders.length === 0 ? <p className="text-[0.8125rem] muted">No wrapped or booked orders to attach it to.</p> : (
            <>
              <label htmlFor={ids.select} className="field-label mb-1 block">Order</label>
              <div className="flex flex-wrap gap-2">
                {/* text-base: 16px, below which iOS zooms the page into a focused field. */}
                <select id={ids.select} autoFocus value={choice} onChange={(e) => setChoice(e.target.value)}
                  className="field min-w-0 max-w-full flex-1 basis-56 text-base">
                  <option value="">Choose an order…</option>
                  {choices.map((o) => <option key={o.id} value={o.id}>{named(o.id)}</option>)}
                </select>
                <button type="button" ref={attachButton} disabled={busy || choice === ''} className={`${BTN} btn-primary`}
                  onClick={() => (c.left_at ? setAsking(true) : attach())}>
                  Attach
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {error && <p role="alert" className="mt-2 text-[0.8125rem] text-[var(--danger)]">{error}</p>}

      {asking && (
        <ConfirmDialog title="Send out" confirmLabel="Send out" irreversible busy={confirm.isPending}
          onCancel={closeAsk}
          onConfirm={async () => { await attach(); closeAsk() }}
          body={sendOutQuestion(c, [named(choice)])} />
      )}
    </li>
  )
}
