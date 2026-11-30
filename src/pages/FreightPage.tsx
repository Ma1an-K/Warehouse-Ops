import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { palletState, useOrders, useOrderCounts, useSendOrder, useBookOrder, useUnbookOrder, type Order } from '../lib/orders'
import { autoLineFor, marksFor, useFreightSync, type SyncData } from '../lib/freightSync'
import { matchesOrder } from '../lib/orderSearch'
import { FreightPanel } from './FreightPanel'
import { ConsignmentMark } from './ConsignmentMark'
import { FreightSyncPanel } from './FreightSyncPanel'
import { ConfirmDialog } from './ConfirmDialog'
import { BookedBadge, CardButton, OrderCard, ProgressBadge, WrappedBadge } from './OrderCard'
import { PalletButton, PalletTags } from './freight/PalletControls'
import { BookDialog } from './freight/BookDialog'
import { RebookWarning } from './freight/RebookWarning'
import { AutoBooked } from './freight/AutoBooked'
import { bookedWith, bookingPrefill, isAutoBooked, missedPickup, pickupLabel, type BookingPrefill } from '../lib/booking'
import { NO_TRACKING, matchesShipment, matchesStatus, statusesOf, useMarkDelivered, useOutForDelivery, type Shipment } from '../lib/shipments'
import { ShipmentCard } from './freight/ShipmentCard'
import type { RpcResult } from '../lib/rpc'

/**
 * The Freight manager's page, open to every staff member: quoting, booking and
 * sending out, with the Freight broker 1 sync's evidence beside the Orders it is
 * about, then following pallets until they are Delivered. Wrapped and Booked
 * are Order statuses; Out for delivery lists the shipments Sent out leaves
 * behind (ADR 0001). A tab is added to TABS.
 */
type Tab = 'wrapped' | 'booked' | 'out'
const TABS: { key: Tab; label: string }[] = [
  { key: 'wrapped', label: 'Wrapped' },
  { key: 'booked', label: 'Booked' },
  { key: 'out', label: 'Out for delivery' },
]

type Dialog = { kind: 'book'; order: Order; initial: BookingPrefill } | { kind: 'send'; order: Order } | { kind: 'unbook'; order: Order }
  | { kind: 'delivered'; shipment: Shipment } | null

/** What the Freight broker 1 sync says about one Order: the line when it booked it, and its marks. */
function SyncNotices({ order, sync, orders }: { order: Order; sync: SyncData | undefined; orders: Order[] }) {
  // Marks come only from a good read: while it loads, or once a read has failed,
  // the cards show without them.
  if (!sync) return null
  const autoLine = autoLineFor(order.id, sync)
  const marks = marksFor(order.id, sync)
  return <>
    {autoLine && <p className="-mt-1 break-words px-3 pb-2 text-xs muted">{autoLine}</p>}
    {marks.length > 0 && (
      <div className="space-y-2 px-3 pb-3">
        {marks.map((m) => (
          <ConsignmentMark key={`${m.consignment.carrier}:${m.consignment.carrier_id}:${m.reason}`}
            mark={m} orderId={order.id} orders={orders} />
        ))}
      </div>
    )}
  </>
}

/**
 * "Freight broker 1 · Carrier A · Pickup Tue 1 Dec 9:00am" on a Booked card:
 * whatever of it is known, and "No pickup seen" once that day has passed
 * without the sync seeing the goods leave.
 */
function BookingLine({ order, missed }: { order: Order; missed: boolean }) {
  const parts = [bookedWith(order), pickupLabel(order)].filter(Boolean)
  if (parts.length === 0) return null
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-2">
      <p aria-label="booking" className="break-words text-sm">{parts.join(' · ')}</p>
      {missed && <span aria-label="missed pickup" className="badge badge-warn">No pickup seen</span>}
    </div>
  )
}

const BOOK_FAILED = "Couldn't book. Try again."
const SAVE_FAILED = "Couldn't save. Try again."

export function FreightPage() {
  const [tab, setTab] = useState<Tab>('wrapped')
  const [query, setQuery] = useState('')
  // Out for delivery's status filter: empty is every status (lib/shipments matchesStatus).
  const [status, setStatus] = useState('')
  // ?order=<id> opens and scrolls to that Order, as on the Orders page.
  const focusedId = useSearchParams()[0].get('order')
  const [quoting, setQuoting] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [bookError, setBookError] = useState<string | null>(null)
  const [deliveredError, setDeliveredError] = useState<string | null>(null)
  // Sent out and Move back to wrapped: a refusal keeps the confirm open and says so.
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const orderCounts = useOrderCounts().data ?? { in_progress: 0, wrapped: 0, booked: 0 }
  const shipments = useOutForDelivery()
  // Out for delivery counts what is still out, not the Delivered ones on their way off.
  const counts = { ...orderCounts, out: (shipments.data ?? []).filter((s) => !s.delivered_at).length }
  const lists = { wrapped: useOrders('wrapped'), booked: useOrders('booked') }
  // A mark names other Orders (its pair, "Or one of these"), often on the other
  // tab, and a person must see who they are confirming; and "Booked in Freight broker 1
  // but not wrapped yet" sits on an in-progress Order. So all three are loaded,
  // shared from the same cache as the Orders page.
  const inProgress = useOrders('in_progress')
  const known = [...(inProgress.data ?? []), ...(lists.wrapped.data ?? []), ...(lists.booked.data ?? [])]
  const { data: orders, isLoading } = tab === 'out' ? { data: undefined, isLoading: false } : lists[tab]
  // Filtered in the browser, as on the Orders page.
  const shown = (orders ?? []).filter((o) => matchesOrder(o, query))
  const sync = useFreightSync()
  const syncData = sync.isSuccess ? sync.data : undefined
  // In-progress Orders the sync has found a booking for, shown under Wrapped so the booking isn't lost.
  const notWrapped = tab === 'wrapped' && syncData
    ? (inProgress.data ?? []).filter((o) => matchesOrder(o, query) && marksFor(o.id, syncData).length > 0)
    : []
  // In-progress Orders moved back after booking: their booking may still be
  // live, so the Freight manager sees them before they are wrapped again.
  const movedBack = tab === 'wrapped'
    ? (inProgress.data ?? []).filter((o) => o.rebook_warning && matchesOrder(o, query) && !notWrapped.includes(o))
    : []
  const sendOrder = useSendOrder(); const bookOrder = useBookOrder(); const unbookOrder = useUnbookOrder()
  const markDelivered = useMarkDelivered()
  const shownShipments = (shipments.data ?? []).filter((s) => matchesShipment(s, query) && matchesStatus(s, status))

  async function delivered(s: Shipment) {
    setDeliveredError(null)
    try {
      const r = await markDelivered.mutateAsync({ sourceId: s.source_id })
      // Already Delivered (by someone else, or by tracking) is what was wanted.
      if (r.ok || r.error_code === 'ALREADY_DELIVERED') { setDialog(null); return }
    } catch { /* said below */ }
    setDeliveredError(SAVE_FAILED)
  }

  const openConfirm = (d: Dialog) => { setConfirmError(null); setDialog(d) }
  async function confirmed(save: () => Promise<RpcResult>) {
    setConfirmError(null)
    try {
      if ((await save()).ok) { setDialog(null); return }
    } catch { /* said below */ }
    setConfirmError(SAVE_FAILED)
  }

  // The popup opens with what the sync, a draft or a job already knows.
  const openBook = (o: Order) => { setBookError(null); setDialog({ kind: 'book', order: o, initial: bookingPrefill(o, syncData) }) }
  async function book(o: Order, b: BookingPrefill) {
    setBookError(null)
    try {
      const r = await bookOrder.mutateAsync({ orderId: o.id, freightCompany: b.freightCompany, carrier: b.carrier })
      if (r.ok) { setDialog(null); return }
    } catch { /* said below */ }
    setBookError(BOOK_FAILED)
  }

  const card = (o: Order) => {
    // Quoting needs a Measured pallet Order; a No pallet Order is never quoted here.
    const pallets = palletState(o)
    const quotable = pallets === 'measured'
    // Known only from a good read of the sync: while it loads, or once a read has failed, nothing is highlighted.
    const missed = syncData ? missedPickup(o, syncData) : false
    return (
    <OrderCard key={o.id} order={o} focused={o.id === focusedId} warn={missed}
      badge={o.status === 'booked' ? <BookedBadge order={o} /> : o.status === 'wrapped' ? <WrappedBadge order={o} /> : <ProgressBadge order={o} />}
      notices={<><RebookWarning order={o} clearable />{o.status === 'booked' && <BookingLine order={o} missed={missed} />}<AutoBooked order={o} /><PalletTags order={o} /><SyncNotices order={o} sync={syncData} orders={known} /></>}
      actions={<>
        {o.status === 'wrapped' && <CardButton onClick={() => openBook(o)} className="btn-primary">Booked</CardButton>}
        <PalletButton order={o} />
        {o.status === 'wrapped' && pallets !== 'no_pallet' && (
          <CardButton aria-expanded={quotable ? quoting === o.id : undefined} disabled={!quotable}
            title={quotable ? undefined : 'Measure the pallets first'}
            onClick={() => setQuoting((q) => (q === o.id ? null : o.id))} className="btn-secondary">
            {quotable && quoting === o.id ? 'Hide freight' : 'Quote freight'}
          </CardButton>
        )}
        {o.status === 'booked' && <CardButton onClick={() => openConfirm({ kind: 'send', order: o })} className="btn-primary">Sent out</CardButton>}
        {/* An auto-booked Order goes back to Wrapped with its Undo instead. */}
        {o.status === 'booked' && !isAutoBooked(o) && <CardButton onClick={() => openConfirm({ kind: 'unbook', order: o })} className="btn-secondary">Move back to wrapped</CardButton>}
        {o.status === 'in_progress' && <span className="text-xs muted">Not wrapped yet</span>}
      </>}
      panel={o.status === 'wrapped' && quotable && quoting === o.id ? <FreightPanel order={o} /> : undefined} />
    )
  }

  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Freight</h1>
        <div className="flex gap-2">
          <input type="search" aria-label="search freight"
            placeholder={tab === 'out' ? 'Search by customer, invoice or consignment…' : 'Search by customer or invoice…'}
            value={query} onChange={(e) => setQuery(e.target.value)} className="field min-w-0 flex-1" />
          {tab === 'out' && (
            <select aria-label="filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="field w-36 shrink-0 sm:w-48">
              <option value="">All statuses</option>
              {statusesOf(shipments.data ?? []).map((name) => <option key={name} value={name}>{name}</option>)}
              <option value={NO_TRACKING}>{NO_TRACKING}</option>
            </select>
          )}
        </div>
        <div className="segment" role="group" aria-label="freight status">
          {TABS.map((t) => (
            <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label} ({counts[t.key]})
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
      {/* The Freight broker 1 sync's health, Check now, and what it couldn't match:
          booking evidence, so not on Out for delivery. */}
      {tab !== 'out' && <FreightSyncPanel />}
      {tab === 'out' ? (
        shipments.isLoading ? <p className="muted">Loading…</p>
          : (shipments.data ?? []).length === 0 ? <p className="muted">Nothing out for delivery.</p>
          : shownShipments.length === 0 ? <p className="muted">{query.trim() ? <>Nothing matches “{query.trim()}”.</> : 'Nothing with this status.'}</p>
          : shownShipments.map((s) => (
            <ShipmentCard key={s.source_id} shipment={s}
              actions={s.delivered_at ? undefined
                : <CardButton onClick={() => { setDeliveredError(null); setDialog({ kind: 'delivered', shipment: s }) }} className="btn-primary">Delivered</CardButton>} />
          ))
      ) : isLoading ? <p className="muted">Loading…</p>
        : (orders ?? []).length === 0 ? <p className="muted">No orders.</p>
        : shown.length === 0 ? <p className="muted">No orders match “{query.trim()}”.</p>
        : shown.map(card)}

      {notWrapped.length > 0 && (
        <section aria-label="booked in Freight broker 1, not wrapped yet" className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">Booked in Freight broker 1, not wrapped yet</h2>
          {notWrapped.map(card)}
        </section>
      )}

      {movedBack.length > 0 && (
        <section aria-label="moved back after booking" className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">Moved back after booking, not wrapped yet</h2>
          {movedBack.map(card)}
        </section>
      )}

      {dialog?.kind === 'book' && (
        <BookDialog customer={dialog.order.customer_name} initial={dialog.initial} busy={bookOrder.isPending} error={bookError}
          onBook={(b) => book(dialog.order, b)} onCancel={() => setDialog(null)} />
      )}
      {dialog?.kind === 'send' && (
        <ConfirmDialog title="Sent out"
          body={<>
            <p>It leaves the Orders page and counts as sold. This can't be undone.</p>
            {confirmError && <p role="alert" className="mt-2 text-[var(--danger)]">{confirmError}</p>}
          </>}
          confirmLabel="Sent out" busy={sendOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={() => confirmed(() => sendOrder.mutateAsync({ orderId: dialog.order.id }))} />
      )}
      {dialog?.kind === 'delivered' && (
        <ConfirmDialog title="Delivered"
          body={<>
            <p>{dialog.shipment.customer_name} has arrived. It stays on Out for delivery for 3 days, marked Delivered.</p>
            {deliveredError && <p role="alert" className="mt-2 text-[var(--danger)]">{deliveredError}</p>}
          </>}
          confirmLabel="Delivered" busy={markDelivered.isPending}
          onCancel={() => setDialog(null)} onConfirm={() => delivered(dialog.shipment)} />
      )}
      {dialog?.kind === 'unbook' && (
        <ConfirmDialog title="Move back to wrapped"
          body={<>
            <p>The order returns to wrapped so its freight can be quoted and booked again.</p>
            {confirmError && <p role="alert" className="mt-2 text-[var(--danger)]">{confirmError}</p>}
          </>}
          confirmLabel="Move back" busy={unbookOrder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={() => confirmed(() => unbookOrder.mutateAsync({ orderId: dialog.order.id }))} />
      )}
      </div>
    </div>
  )
}
