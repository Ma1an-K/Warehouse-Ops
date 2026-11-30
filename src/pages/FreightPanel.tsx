import { useMemo, useRef, useState } from 'react'
import {
  BOOKING_TEXT_MAX, DEFAULT_ITEM_DESCRIPTION, FREIGHT_EXTRAS, FreightError, createBroker2Job, createBroker1Draft, defaultPickupAt, getFreightQuotes,
  useAddressBook, useCustomerDestination, useRecordBroker2Job, useRecordBroker1Draft, useSaveOrderFreight,
  type Broker2JobRecord, type CarrierQuotes, type Broker1DraftRecord, type Destination, type FreightBooking, type FreightExtra, type FreightQuote, type QuoteInput,
} from '../lib/freight'
import type { Order } from '../lib/orders'
import { describeShipTo, suggestDestination } from '../lib/shipTo'
import { DestinationPicker } from './freight/DestinationPicker'
import { PalletRows, emptyPallet, fromPallets, toPallets, type PalletDraft } from './freight/PalletRows'

const money = (n: number) => n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' })

function days(n: number | null): string | null {
  if (n === null) return null
  if (n === 0) return 'under 1 business day'
  return n === 1 ? '1 business day' : `${n} business days`
}

const extraLabels = (ids: FreightExtra[]) =>
  ids.map((id) => FREIGHT_EXTRAS.find((x) => x.id === id)?.label ?? id).join(', ')

const INSTRUCTIONS_MAX = 500

const melbourneDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(at)
const melbourneToday = () => melbourneDay(new Date())

/** "Thu 19 Nov" for a carrier's "YYYY-MM-DD". */
function dayLabel(day: string): string {
  const part = (o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-AU', { ...o, timeZone: 'UTC' })
  return `${part({ weekday: 'short' })} ${part({ day: 'numeric' })} ${part({ month: 'short' })}`
}

/** `input` is exactly what the prices are for, so a job made from one of them is for the same delivery. */
type Results = { carriers: CarrierQuotes[]; error: string | null; input: QuoteInput & { pickup_at: string } }

const quoteKey = (q: FreightQuote) => q.courier + q.service + q.account

// What a person can make from a quote, per carrier. Neither books anything:
// each waits on the carrier's own website for the head of freight.
const MAKERS = {
  'Freight broker 2': {
    button: 'Create Freight broker 2 job', confirm: 'Create job', group: 'Create a Freight broker 2 job',
    makes: 'This makes a pending job at Freight broker 2',
    safe: "Nothing is charged and the carrier isn't told until it is despatched on Freight broker 2's website.",
    next: "It is pending. Check it, then despatch it under Pending jobs on Freight broker 2's website.",
    needs: "A Freight broker 2 job needs a street address. Choose this customer from the address book to make one here, or book it on Freight broker 2's website.",
    unconfirmed: "Freight broker 2 didn't confirm the job. Look under Pending jobs on Freight broker 2's website before trying again.",
  },
  'Freight broker 1': {
    button: 'Create Freight broker 1 draft', confirm: 'Create draft', group: 'Create a Freight broker 1 draft',
    makes: 'This makes a draft in Freight broker 1',
    safe: "Nothing is booked and the carrier isn't told until it is converted in Freight broker 1.",
    next: 'It is a draft. Check it, then convert it under Pending consignments in Freight broker 1.',
    needs: 'A Freight broker 1 draft needs an address-book destination. Choose this customer from the address book to make one here, or book it in Freight broker 1.',
    unconfirmed: "Freight broker 1 didn't confirm the draft. Look under Pending consignments in Freight broker 1 before trying again.",
  },
} as const
type Maker = keyof typeof MAKERS

/** What was made for this order with one carrier, and what to do with it next. */
function MadeNote({ title, made, extra, next }: {
  title: string; made: { created_at?: string; courier?: string; service?: string; pickup_at?: string }; extra?: string; next: string
}) {
  const when = made.created_at && !Number.isNaN(Date.parse(made.created_at)) ? `Made ${dayLabel(melbourneDay(new Date(made.created_at)))}` : 'Made just now'
  const parts = [when, [made.courier, made.service].filter(Boolean).join(' · '), made.pickup_at ? `pick-up ${dayLabel(made.pickup_at.slice(0, 10))}` : '', extra ?? '']
  return (
    <p role="status" aria-label={title.replace(/ \S+$/, '')} className={`${CARD} text-sm`}>
      <span className="block font-medium">{title}</span>
      <span className="muted block text-xs">{parts.filter(Boolean).join(', ')}.</span>
      <span className="block">{next}</span>
    </p>
  )
}

const CARD = 'rounded-lg border p-3 text-left border-[var(--line-strong)]'

function QuoteRow({ q, children }: { q: FreightQuote; children?: React.ReactNode }) {
  const d = days(q.days)
  return (
    <li className="px-3 py-2">
      <span className="font-medium">{q.courier} · {q.service}</span>
      <span className="muted block text-xs">{q.account}</span>
      {d && <span className="block">{d}</span>}
      {q.eta && <span className="block">Expected {dayLabel(q.eta)}</span>}
      <span className="num block">
        before GST {money(q.before_gst)} · GST {money(q.gst)} · total {money(q.total)}
      </span>
      {children}
    </li>
  )
}

/**
 * Quotes a wrapped order's pallets with each carrier. What is typed is saved
 * with the order when quotes are requested, but never blocks the prices.
 */
export function FreightPanel({ order }: { order: Order }) {
  const saved = order.freight
  const customer = useCustomerDestination(order.customer_name)
  const save = useSaveOrderFreight()
  const recordJob = useRecordBroker2Job()
  const recordDraft = useRecordBroker1Draft()
  // What was made in this sitting, until the order comes back from the server with it.
  const [madeJob, setMadeJob] = useState<Broker2JobRecord | null>(null)
  const [madeDraft, setMadeDraft] = useState<Broker1DraftRecord | null>(null)
  const job = madeJob ?? saved?.broker2_job ?? null
  const draft = madeDraft ?? saved?.broker1_draft ?? null
  const jobTitle = job ? `Freight broker 2 job ${job.job_id}` : null
  const draftTitle = draft ? `Freight broker 1 draft ${draft.number ?? draft.draft_id}` : null
  // The quote somebody pressed Create on and has not yet confirmed.
  const [confirming, setConfirming] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [jobError, setJobError] = useState<string | null>(null)

  // undefined: the person has not touched it, so the saved or remembered one stands.
  const [picked, setPicked] = useState<Destination | null | undefined>(undefined)
  // The invoice's own address beats the customer's last one: it belongs to this order.
  const book = useAddressBook()
  const invoice = useMemo(() => suggestDestination(order.ship_to, book.data ?? []), [order.ship_to, book.data])
  const destination = picked !== undefined
    ? picked
    : (saved?.destination ?? invoice?.destination ?? customer.data ?? null)
  const usingInvoice = invoice !== null && JSON.stringify(destination) === JSON.stringify(invoice.destination)
  // The warehouse's rows, or the last quote's, with any missing weight estimated.
  const [pallets, setPallets] = useState<PalletDraft[]>(() =>
    saved && saved.pallets.length > 0 ? fromPallets(saved.pallets, order.weight_kg) : [emptyPallet(order.weight_kg)])
  const [extras, setExtras] = useState<FreightExtra[]>(saved?.extras ?? [])
  const [instructions, setInstructions] = useState(saved?.instructions ?? '')
  // A saved pick-up that has since passed is no use: start again from the next working morning.
  const [pickupAt, setPickupAt] = useState(() => {
    const was = saved?.booking?.pickup_at
    return was && was.slice(0, 10) >= melbourneToday() ? was : defaultPickupAt()
  })
  const [itemDescription, setItemDescription] = useState(saved?.booking?.item_description ?? DEFAULT_ITEM_DESCRIPTION)
  // The customer's name until somebody has saved their own, even a blank one.
  const [reference, setReference] = useState(saved?.booking ? (saved.booking.reference ?? '') : order.customer_name.slice(0, BOOKING_TEXT_MAX))
  // The customer's PO until somebody has saved their own: the Freight broker 1 booking sync matches on it.
  const [reference2, setReference2] = useState(saved?.booking
    ? (saved.booking.reference2 ?? '')
    : (order.purchase_order ?? '').slice(0, BOOKING_TEXT_MAX))
  const booking: FreightBooking = { pickup_at: pickupAt, item_description: itemDescription, reference, reference2 }
  // The details that change no price, as last sent to be saved, so leaving a box unchanged saves nothing.
  const details = JSON.stringify([instructions, itemDescription, reference, reference2])
  const savedDetails = useRef(JSON.stringify([saved?.instructions ?? '', saved?.booking?.item_description ?? '', saved?.booking?.reference ?? '', saved?.booking?.reference2 ?? '']))
  // Who receives at an address-book destination, for the freight desk to check.
  const receiver = destination?.source === 'address_book'
    ? book.data?.find((e) => e.id === destination.broker1_location_id)
    : undefined
  const [results, setResults] = useState<Results | null>(null)
  const [openCarrier, setOpenCarrier] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  // Only the newest request may answer, and any edit retires the one in flight.
  const latest = useRef(0)

  // A quote for details that have since changed is worse than none.
  function edited() {
    latest.current += 1
    setResults(null); setOpenCarrier(null); setFormError(null); setSaveFailed(false)
    setShowErrors(false); setBusy(false); setConfirming(null); setJobError(null)
  }

  async function quote(e: React.FormEvent) {
    e.preventDefault()
    const palletList = toPallets(pallets)
    if (!destination || !palletList || pickupAt === '') {
      setShowErrors(true)
      setFormError(!destination ? "Choose where it's going." : !palletList ? "Fill in every pallet's size and weight." : 'Choose when it is picked up.')
      return
    }
    const input: Results['input'] = {
      destination, pallets: palletList, extras, pickup_at: pickupAt,
      ...(itemDescription.trim() !== '' ? { item_description: itemDescription.trim() } : {}),
    }
    const id = ++latest.current
    setBusy(true); setResults(null); setOpenCarrier(null); setFormError(null); setSaveFailed(false)
    setConfirming(null); setJobError(null)

    // The save never holds up the prices.
    savedDetails.current = details
    save.mutateAsync({ orderId: order.id, input, instructions, booking }).then(
      (r) => { if (!r.ok && id === latest.current) setSaveFailed(true) },
      () => { if (id === latest.current) setSaveFailed(true) },
    )

    try {
      const carriers = await getFreightQuotes(input, order.id)
      if (id === latest.current) setResults({ carriers, error: null, input })
    } catch (err) {
      if (id === latest.current) {
        const error = err instanceof FreightError ? err.message : "Couldn't get prices. Try again."
        setResults({ carriers: [], error, input })
      }
    } finally {
      if (id === latest.current) setBusy(false)
    }
  }

  // The note, the description and the references change no price, so editing them keeps the quotes on screen.
  // They are saved with Get quotes, and again on leaving a box once the rest is filled in.
  function saveDetails() {
    const palletList = toPallets(pallets)
    if (details === savedDetails.current || !destination || !palletList) return
    savedDetails.current = details
    const failed = () => setSaveFailed(true)
    save.mutateAsync({ orderId: order.id, input: { destination, pallets: palletList, extras }, instructions, booking })
      .then((r) => { if (!r.ok) failed() }, failed)
  }

  // A pending job at Freight broker 2, or a draft in Freight broker 1, for one quoted service.
  // Pressed twice on purpose: once to ask, once to confirm.
  async function create(carrier: Maker, q: FreightQuote) {
    if (!results || creating) return
    const { input } = results
    const quoted = { courier: q.courier, service: q.service, pickup_at: input.pickup_at }
    setCreating(true); setJobError(null)
    try {
      let title: string
      let keep: () => Promise<{ ok: boolean }>
      if (carrier === 'Freight broker 2') {
        if (!q.book) return
        const r = await createBroker2Job({
          ...input, service: q.book,
          contact: { name: receiver?.contact, phone: receiver?.phone, email: receiver?.email },
          reference, instructions,
        })
        const kept: Broker2JobRecord = { job_id: r.job_id, ...quoted, ...(r.consignment ? { consignment: r.consignment } : {}) }
        setMadeJob(kept); title = `Freight broker 2 job ${r.job_id}`
        keep = () => recordJob.mutateAsync({ orderId: order.id, job: kept })
      } else {
        if (!q.draft) return
        const r = await createBroker1Draft({ ...input, service: q.draft, reference, reference2, instructions })
        const kept: Broker1DraftRecord = { draft_id: r.draft_id, ...quoted, ...(r.number ? { number: r.number } : {}) }
        setMadeDraft(kept); title = `Freight broker 1 draft ${r.number ?? r.draft_id}`
        keep = () => recordDraft.mutateAsync({ orderId: order.id, draft: kept })
      }
      setConfirming(null)
      // It exists whatever happens next, so a failed save is said plainly, with the number.
      const unsaved = () => setJobError(`${title} was made, but its number wasn't saved on this order. Write it down.`)
      await keep().then((s) => { if (!s.ok) unsaved() }, unsaved)
    } catch (err) {
      setJobError(err instanceof FreightError ? err.message : MAKERS[carrier].unconfirmed)
    } finally {
      setCreating(false)
    }
  }
  // Freight broker 2 delivers to a street address, and Freight broker 1 fills the receiver in
  // from its address book; only an address-book destination gives either.
  const quotedTo = results?.input.destination
  const inBook = quotedTo?.source === 'address_book'
  const canMake: Record<Maker, boolean> = {
    'Freight broker 2': inBook && !!quotedTo.name?.trim() && !!quotedTo.street?.trim(),
    'Freight broker 1': inBook,
  }
  const makerFor = (carrier: string, q: FreightQuote): Maker | null =>
    carrier === 'Freight broker 2' && q.book ? 'Freight broker 2' : carrier === 'Freight broker 1' && q.draft ? 'Freight broker 1' : null

  function toggle(id: FreightExtra, on: boolean) {
    setExtras(on ? [...extras, id] : extras.filter((x) => x !== id))
    edited()
  }

  return (
    <form onSubmit={quote} className="space-y-4 border-t border-[var(--line)] px-3 py-3" aria-label="freight quote">
      <p className="section-label">Freight</p>

      {job && jobTitle && (
        <MadeNote title={jobTitle} made={job} extra={job.consignment ? `consignment ${job.consignment}` : ''} next={MAKERS['Freight broker 2'].next} />
      )}
      {draft && draftTitle && <MadeNote title={draftTitle} made={draft} next={MAKERS['Freight broker 1'].next} />}

      <DestinationPicker value={destination} autoFocus
        onChange={(d) => { setPicked(d); edited() }} />

      {order.ship_to && (
        <p className="muted -mt-2 text-xs" aria-label="invoice address">
          <span className="block">On the invoice: {describeShipTo(order.ship_to)}</span>
          {!invoice && <span className="block">Not enough of it to price. Choose where it&apos;s going.</span>}
          {invoice && usingInvoice && (
            <span className="block">
              {invoice.inAddressBook
                ? 'Matched to the Freight broker 1 address book.'
                : 'Not in the Freight broker 1 address book, so it is priced to the suburb. Check it.'}
            </span>
          )}
          {invoice && !usingInvoice && (
            <button type="button" className="btn btn-secondary btn-sm mt-1"
              onClick={() => { setPicked(invoice.destination); edited() }}>
              Use the invoice address
            </button>
          )}
        </p>
      )}

      {destination?.source === 'address_book' && book.data && (
        <p className="muted -mt-2 text-xs" aria-label="receiver contact">
          {receiver && (receiver.contact || receiver.phone || receiver.email)
            ? <>Freight broker 1 has for this address: {[receiver.contact, receiver.phone, receiver.email].filter(Boolean).join(' · ')}. Check it before booking.</>
            : 'Freight broker 1 has no contact, phone or email saved for this address.'}
        </p>
      )}

      <div>
        <p className="section-label mb-2">Pallets</p>
        <PalletRows rows={pallets} orderWeightKg={order.weight_kg} showErrors={showErrors}
          onChange={(rows) => { setPallets(rows); edited() }} />
      </div>

      <fieldset>
        <legend className="section-label mb-2">Extras</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {FREIGHT_EXTRAS.map((x) => (
            <label key={x.id} className="flex items-center gap-2">
              <input type="checkbox" checked={extras.includes(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} />
              {x.label}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="field-label">Pick-up</span>
        <input type="datetime-local" aria-label="Pick-up" className="field w-56" value={pickupAt} min={`${melbourneToday()}T00:00`}
          aria-invalid={showErrors && pickupAt === '' ? true : undefined}
          onChange={(e) => { setPickupAt(e.target.value); edited() }} />
        <span className="muted text-xs">Both carriers price and date the delivery from this.</span>
      </label>

      <fieldset>
        <legend className="section-label mb-2">For the booking</legend>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1">
            <span className="field-label">Freight broker 2 item description</span>
            <input type="text" maxLength={BOOKING_TEXT_MAX} className="field w-64" value={itemDescription}
              onChange={(e) => setItemDescription(e.target.value)} onBlur={saveDetails} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">Reference</span>
            <input type="text" maxLength={BOOKING_TEXT_MAX} className="field w-64" value={reference}
              onChange={(e) => setReference(e.target.value)} onBlur={saveDetails} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="field-label">Freight broker 1 second reference</span>
            <input type="text" maxLength={BOOKING_TEXT_MAX} className="field w-64" value={reference2}
              onChange={(e) => setReference2(e.target.value)} onBlur={saveDetails} />
          </label>
        </div>
      </fieldset>

      <div>
        <label>
          <span className="field-label">Special instructions</span>
          <textarea rows={2} maxLength={INSTRUCTIONS_MAX} value={instructions} className="field w-full"
            placeholder="For the driver, e.g. call before delivery"
            onChange={(e) => setInstructions(e.target.value)} onBlur={saveDetails} />
        </label>
        <p className="muted mt-1 text-xs">
          Saved with the order for when it is booked. It doesn&apos;t change the prices.
        </p>
        {order.notes?.trim() && instructions.trim() === '' && (
          <button type="button" className="btn btn-secondary btn-sm mt-1"
            onClick={() => setInstructions(order.notes!.trim().slice(0, INSTRUCTIONS_MAX))}>
            Use the order notes
          </button>
        )}
      </div>

      <div>
        <button type="submit" disabled={busy} className="btn btn-secondary btn-sm">
          {busy ? 'Getting quotes…' : 'Get quotes'}
        </button>
        {formError && <p role="alert" className="mt-2 text-sm text-[var(--danger,#b42318)]">{formError}</p>}
      </div>

      {results && (
        <div>
          {results.error && (
            <p role="alert" className={`${CARD} mb-2 text-sm`}>{results.error}</p>
          )}
          {/* A status region, so a screen reader hears the prices arrive. The error stays outside it: an alert nested in a status is read twice. */}
          <div role="status" className="grid gap-2 sm:grid-cols-2">
            {results.carriers.map((c) => {
              if (!c.available) {
                return (
                  <div key={c.carrier} aria-disabled="true" className={`${CARD} muted opacity-60`}>
                    <span className="block font-medium">{c.carrier}</span>
                    <span className="block text-sm">Not implemented yet</span>
                  </div>
                )
              }
              if (c.error) {
                return (
                  <div key={c.carrier} className={CARD}>
                    <span className="block font-medium">{c.carrier}</span>
                    <span className="muted block text-sm">{c.error}</span>
                  </div>
                )
              }
              if (c.quotes.length === 0) {
                return (
                  <div key={c.carrier} className={CARD}>
                    <span className="block font-medium">{c.carrier}</span>
                    <span className="muted block text-sm">
                      No prices came back for this delivery. Check it in the {c.carrier} portal.
                    </span>
                  </div>
                )
              }
              const open = openCarrier === c.carrier
              return (
                <button key={c.carrier} type="button" aria-expanded={open}
                  onClick={() => setOpenCarrier(open ? null : c.carrier)}
                  className={`${CARD} !border-[var(--accent)] bg-[var(--accent-soft)]`}>
                  <span className="flex items-center justify-between">
                    <span className="font-medium">{c.carrier}</span>
                    <span aria-hidden="true" className="muted">{open ? '▾' : '▸'}</span>
                  </span>
                  <span className="num block text-lg font-semibold">from {money(c.quotes[0].total)}</span>
                  {c.unpriced && c.unpriced.length > 0 && (
                    <span className="muted block text-xs">Doesn&apos;t price: {extraLabels(c.unpriced)}</span>
                  )}
                </button>
              )
            })}
          </div>

          {results.carriers.filter((c) => c.available && c.carrier === openCarrier).map((c) => (
            <ol key={c.carrier} aria-label={`${c.carrier} cheapest options`}
              className="mt-2 divide-y divide-[var(--line)] rounded-lg border border-[var(--accent-line)] text-sm">
              {c.quotes.map((q) => {
                const key = c.carrier + quoteKey(q)
                const maker = makerFor(c.carrier, q)
                const m = maker && canMake[maker] ? MAKERS[maker] : null
                const already = maker === 'Freight broker 2' ? jobTitle : draftTitle
                return (
                  <QuoteRow key={key} q={q}>
                    {maker && m && confirming !== key && (
                      <button type="button" className="btn btn-secondary btn-sm mt-2" disabled={creating}
                        onClick={() => { setConfirming(key); setJobError(null) }}>
                        {m.button}
                      </button>
                    )}
                    {maker && m && confirming === key && (
                      <span className="mt-2 block" role="group" aria-label={`${m.group} with ${q.courier} ${q.service}`}>
                        <span className="block">
                          {m.makes} with {q.courier} · {q.service}, picked up {dayLabel(results.input.pickup_at.slice(0, 10))}. {m.safe}
                        </span>
                        {already && <span className="block font-medium">This order already has {already}. This makes another one.</span>}
                        <span className="mt-2 flex gap-2">
                          <button type="button" className="btn btn-primary btn-sm" disabled={creating} onClick={() => create(maker, q)}>
                            {creating ? 'Creating…' : m.confirm}
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={creating} onClick={() => setConfirming(null)}>
                            Cancel
                          </button>
                        </span>
                      </span>
                    )}
                  </QuoteRow>
                )
              })}
            </ol>
          ))}
          {results.carriers.filter((c) => c.carrier === openCarrier).map((c) => {
            const maker = c.quotes.map((q) => makerFor(c.carrier, q)).find((x) => x !== null)
            return maker && !canMake[maker] ? <p key={c.carrier} className="muted mt-2 text-xs">{MAKERS[maker].needs}</p> : null
          })}
          {jobError && <p role="alert" className="mt-2 text-sm text-[var(--danger,#b42318)]">{jobError}</p>}

        </div>
      )}
      {saveFailed && <p className="muted text-xs">These details weren&apos;t saved.</p>}
    </form>
  )
}
