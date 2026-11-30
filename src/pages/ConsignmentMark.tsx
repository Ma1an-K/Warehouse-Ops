import { useId, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  evidenceText, foundText, markHeadline, offers, SYNC_COPY, useConfirmConsignment, useRejectConsignment,
  type MarkReason, type OrderMark,
} from '../lib/freightSync'
import type { RpcResult } from '../lib/rpc'
import { ConfirmDialog } from './ConfirmDialog'
import { answerWith, CONFIRM_MESSAGES, GONE, nameOf, pickNames, sendOutQuestion, SIGNED_OUT, type NamedOrder } from './consignmentAnswers'

const REJECT_MESSAGES: Record<string, string> = {
  // Someone linked it to this order meanwhile; un-booking is how that is undone.
  BAD_STATE: 'It is already linked to this order. Move the order back to wrapped to undo that.',
  NOT_FOUND: GONE,
  FORBIDDEN: SIGNED_OUT,
}

/** The checks are worth showing where the question is which order it is, not on a linked order's delay or cancellation. */
const ABOUT_THE_MATCH: MarkReason[] = ['suggest', 'shared_key', 'would_move', 'not_wrapped']

/**
 * One of the Freight broker 1 sync's marks on an order card: what it found, why, and
 * the answers it offers (R15: `offers`). "It's this order" confirms this order,
 * with its pair when it has one; "Or one of these" confirms another candidate
 * instead. Once Freight broker 1 shows the goods picked up, confirming sends the
 * order out, which can't be undone, so it asks first, like the card's own Send
 * out. The buttons lock while an answer saves and stay locked once it has,
 * until the refetch takes the mark away.
 */
export function ConsignmentMark({ mark, orderId, orders }: {
  mark: OrderMark; orderId: string
  /** The orders the page has loaded, to name this order, its pair and the other candidates. */
  orders: NamedOrder[]
}) {
  const confirm = useConfirmConsignment()
  const reject = useRejectConsignment()
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The orders a confirm would send out, while the person is asked; and the button that asked, to return to.
  const [asking, setAsking] = useState<string[] | null>(null)
  const asker = useRef<HTMLButtonElement | null>(null)
  const id = useId()
  const can = offers(mark)
  const others = can.confirm ? mark.others : []
  // The orders a person picks between here (this one, its pair, the others), named so no two read the same.
  const names = pickNames([orderId, ...(mark.pairWith ? [mark.pairWith] : []), ...others.map((o) => o.order_ref)], orders)
  const named = (ref: string) => names.get(ref) ?? nameOf(ref, orders)
  const headline = markHeadline(mark)
  const found = foundText(mark.consignment)
  const why = ABOUT_THE_MATCH.includes(mark.reason) ? evidenceText(mark.evidence) : ''
  const answered = confirm.data?.ok === true || reject.data?.ok === true
  const busy = confirm.isPending || reject.isPending || answered
  const consignment = { carrier: mark.consignment.carrier, carrier_id: mark.consignment.carrier_id }

  async function answer(send: () => Promise<RpcResult>, messages: Record<string, string>) {
    setError(null)
    setError(await answerWith(send, messages))
  }
  const confirmOrders = (orderIds: string[]) => answer(() => confirm.mutateAsync({ consignment, orderIds }), CONFIRM_MESSAGES)
  const rejectThis = () => answer(() => reject.mutateAsync({ consignment, orderId }), REJECT_MESSAGES)
  // Like the card's own buttons: a tap here answers the mark and nothing else.
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn() }
  // A wrapped order goes straight through Booked to Sent out, a booked one is sent out: either way, ask first.
  const confirmOrAsk = (orderIds: string[]) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (!mark.consignment.left_at) { confirmOrders(orderIds); return }
    asker.current = e.currentTarget
    setAsking(orderIds)
  }
  // Back to the button that asked: after Cancel, or after a refusal the mark now explains.
  const closeAsk = () => { setAsking(null); asker.current?.focus() }

  const ids = { head: `${id}-head`, pair: `${id}-pair`, list: `${id}-list`, toggle: `${id}-toggle` }
  const hasActions = can.confirm || can.reject || others.length > 0
  // 44px tall for a thumb, a step smaller in type than the card's body so the mark stays compact.
  const btn = 'btn min-h-[44px] px-3 text-[0.8125rem]'

  return (
    <div role="group" aria-labelledby={ids.head}
      className="rounded-md border-l-[3px] border-[var(--warn)] bg-[var(--warn-soft)] px-2.5 py-2 text-[0.8125rem] text-[var(--ink-soft)]">
      <p id={ids.head} className="flex gap-1.5 font-medium text-[var(--ink)]">
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warn)]" />
        <span className="min-w-0 break-words">{headline}</span>
      </p>
      <div className="min-w-0 pl-5">
        {headline !== found && <p className="break-words">{found}</p>}
        {mark.pairWith && <p id={ids.pair}>One consignment with {nameOf(mark.pairWith, orders)}</p>}
        {why && <p className="break-words">{why}</p>}

        {hasActions && (
          <div className="mt-2 flex flex-wrap gap-2">
            {can.confirm && (
              <button type="button" disabled={busy} className={`${btn} btn-secondary`}
                aria-describedby={mark.pairWith ? ids.pair : undefined}
                onClick={confirmOrAsk(mark.pairWith ? [orderId, mark.pairWith] : [orderId])}>
                {SYNC_COPY.confirm}
              </button>
            )}
            {can.reject && (
              <button type="button" disabled={busy} className={`${btn} btn-plain`} onClick={stop(rejectThis)}>
                {SYNC_COPY.reject}
              </button>
            )}
            {others.length > 0 && (
              <button type="button" id={ids.toggle} disabled={busy} className={`${btn} btn-plain`}
                aria-expanded={choosing} aria-controls={ids.list} onClick={stop(() => setChoosing((c) => !c))}>
                {SYNC_COPY.others}<span aria-hidden="true" className="muted">{choosing ? '▾' : '▸'}</span>
              </button>
            )}
          </div>
        )}

        {choosing && others.length > 0 && (
          <ul id={ids.list} aria-labelledby={ids.toggle} className="mt-2 space-y-1.5">
            {others.map((o) => {
              const reason = evidenceText(o.evidence)
              return (
                <li key={o.order_ref}>
                  <button type="button" disabled={busy} onClick={confirmOrAsk([o.order_ref])}
                    className={`${btn} btn-plain w-full flex-col items-start gap-0 py-1.5 text-left`}>
                    <span className="font-medium">{named(o.order_ref)}</span>
                    {reason && <span className="text-xs text-[var(--ink-soft)]">{reason}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {error && <p role="alert" className="mt-2 text-[var(--danger)]">{error}</p>}
      </div>

      {asking && (
        <ConfirmDialog title="Send out" confirmLabel="Send out" irreversible busy={confirm.isPending}
          onCancel={closeAsk}
          onConfirm={async () => { await confirmOrders(asking); closeAsk() }}
          body={sendOutQuestion(mark.consignment, asking.map(named))} />
      )}
    </div>
  )
}
