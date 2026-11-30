// Freight quotes for wrapped pallets.
//
// Freight broker 1 prices come from Freight broker 1 and Freight broker 2's from Freight broker 2, both through
// the `freight` Edge Function. The function holds the carriers' tokens; the
// browser only ever holds its own session. Each carrier answers on its own, so
// one failing never hides the other's prices.

import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'
import { MAX_PALLETS, nextBusinessDay9am } from './freightShared/quotes'
import type {
  AddressBookEntry, Broker2Service, Destination, FreightExtra, FreightQuote, Broker1Draft, Broker1Service, Pallet, PalletType, QuoteInput, Suburb,
} from './freightShared/quotes'
import type { Broker2Job, JobContact } from './freightShared/quotes'

export type { FreightExtra, Pallet, PalletType, Destination, QuoteInput, FreightQuote, AddressBookEntry, Suburb }

/**
 * A pallet row as saved on the Order. The warehouse records the type and the
 * sizes; the weights come later, from the quote form. Any part may be missing
 * until it is measured.
 */
export type SavedPallet = { type: PalletType; length_cm?: number; width_cm?: number; height_cm?: number; pallet_kg?: number; weight_kg?: number }
export { MAX_PALLETS }

/**
 * What the freight desk settles for the booking, beside the pallets. The
 * pick-up changes prices and dates; the rest is only used when a job is booked.
 */
export type FreightBooking = { pickup_at?: string; item_description?: string; reference?: string; reference2?: string }
export const BOOKING_TEXT_MAX = 100
export const DEFAULT_ITEM_DESCRIPTION = 'Cleaning products'

/** 09:00 on the next working day in Melbourne, as a datetime-local value. */
export const defaultPickupAt = (now: Date = new Date()) => nextBusinessDay9am(now).slice(0, 16)

export const FREIGHT_EXTRAS: { id: FreightExtra; label: string }[] = [
  { id: 'tail_lift', label: 'Tail-lift' },
  { id: 'residential', label: 'Residential delivery' },
  { id: 'hand_unload', label: 'Hand unload' },
  { id: 'crane', label: 'Crane truck' },
  { id: 'authority_to_leave', label: 'Authority to leave' },
]

// UNCONFIRMED: a job was sent and no answer came back, so it may or may not exist.
export type FreightErrorCode = 'NOT_CONFIGURED' | 'UNAUTHORIZED' | 'REJECTED' | 'UNREACHABLE' | 'UNCONFIRMED'

/** `message` is ready to show to the person at the desk. */
export class FreightError extends Error {
  code: FreightErrorCode
  constructor(code: FreightErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const UNAUTHORIZED = 'Your session has ended. Sign in again.'

const JOB_UNCONFIRMED = "Freight broker 2 didn't confirm the job, so it may or may not have been made. Look under Pending jobs on Freight broker 2's website before trying again."
const DRAFT_UNCONFIRMED = "Freight broker 1 didn't confirm the draft, so it may or may not have been made. Look under Pending consignments in Freight broker 1 before trying again."

/**
 * One POST to the freight function under the caller's session. `carrier` only
 * words the errors. `lost` is what a request that got no answer means, for a
 * call where "try again" would be the wrong advice.
 */
export async function callFreight<T>(payload: Record<string, unknown>, carrier = 'Freight broker 1', lost?: () => FreightError): Promise<T> {
  const unreachable = () => new FreightError('UNREACHABLE', `Couldn't reach ${carrier}. Try again.`)
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  // No session, no call: it could only earn a 401.
  if (!token) throw new FreightError('UNAUTHORIZED', UNAUTHORIZED)

  let res: Response
  try {
    res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/freight`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch {
    throw (lost ?? unreachable)()
  }

  if (res.ok) {
    try { return (await res.json()) as T } catch { throw (lost ?? unreachable)() }
  }
  if (res.status === 503) throw new FreightError('NOT_CONFIGURED', `${carrier} prices aren't set up yet.`)
  if (res.status === 401) throw new FreightError('UNAUTHORIZED', UNAUTHORIZED)
  const body = await res.json().catch(() => null) as { error?: unknown; message?: unknown } | null
  if (res.status === 422 && typeof body?.message === 'string' && body.message.trim() !== '') throw new FreightError('REJECTED', body.message)
  if (body?.error === 'JOB_UNCONFIRMED') throw (lost ?? unreachable)()
  // A gateway error with no word from our own function: a job that was sent may have gone through.
  if (lost && typeof body?.error !== 'string') throw lost()
  throw unreachable()
}

/** What a Freight broker 2 job is created from: the delivery as quoted, the service chosen, and the booking details. */
export type Broker2JobRequest = QuoteInput & { pickup_at: string; service: Broker2Service; contact: JobContact; reference?: string; instructions?: string }
/** The Freight broker 2 job kept on an order. Freight broker 2 cannot be asked for it again, so this is all the app knows. */
export type Broker2JobRecord = { job_id: number; consignment?: string; courier?: string; service?: string; pickup_at?: string; created_at?: string }

/**
 * Creates one pending job at Freight broker 2. It costs nothing and no carrier is told
 * until somebody despatches it on Freight broker 2's website. Sent once, never retried.
 */
export function createBroker2Job(request: Broker2JobRequest): Promise<Broker2Job> {
  return callFreight<Broker2Job>({ action: 'broker2_create_job', ...request }, 'Freight broker 2', () => new FreightError('UNCONFIRMED', JOB_UNCONFIRMED))
}

/** What a Freight broker 1 draft is created from: the delivery as quoted, the route chosen, and the booking details. */
export type Broker1DraftRequest = QuoteInput & { pickup_at: string; service: Broker1Service; reference?: string; reference2?: string; instructions?: string }
/** The Freight broker 1 draft kept on an order: its Freight broker 1 id and the "PC…" number Freight broker 1 shows. */
export type Broker1DraftRecord = { draft_id: number; number?: string; courier?: string; service?: string; pickup_at?: string; created_at?: string }

/**
 * Creates one draft (a pending consignment) in Freight broker 1. Nothing is booked and
 * no carrier is told until somebody converts it there. Sent once, never retried.
 */
export function createBroker1Draft(request: Broker1DraftRequest): Promise<Broker1Draft> {
  return callFreight<Broker1Draft>({ action: 'broker1_create_draft', ...request }, 'Freight broker 1', () => new FreightError('UNCONFIRMED', DRAFT_UNCONFIRMED))
}

export function useRecordBroker1Draft() {
  return useMutation<RpcResult, Error, { orderId: string; draft: Broker1DraftRecord }>({
    mutationFn: (v) => rpc('record_broker1_draft', { p_order: v.orderId, p_draft: v.draft }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['orders'] }) },
  })
}

export function useRecordBroker2Job() {
  return useMutation<RpcResult, Error, { orderId: string; job: Broker2JobRecord }>({
    mutationFn: (v) => rpc('record_broker2_job', { p_order: v.orderId, p_job: v.job }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['orders'] }) },
  })
}

/** `error` is why this carrier has no prices; `unpriced` are extras its prices do not cover. */
export type CarrierQuotes = { carrier: string; available: boolean; quotes: FreightQuote[]; error?: string; unpriced?: FreightExtra[] }
type Priced = { quotes: FreightQuote[]; unpriced_extras?: FreightExtra[] }
type Carrier = { name: string; available: boolean; quote: (input: QuoteInput, orderId: string) => Promise<Priced> }

/** How many services a carrier shows. */
export const TOP = 3

/** The cheapest services by what is actually charged, GST included. */
export function rankQuotes(quotes: FreightQuote[]): FreightQuote[] {
  return [...quotes].sort((a, b) => a.total - b.total).slice(0, TOP)
}

// Of Freight broker 1's couriers only Carriers A and B deliver to a home, whatever Freight broker 1
// prices. With Residential delivery ticked, the rest are not real options.
// Freight broker 1 names them "Carrier A" and "Carrier B".
const deliversToHomes = (q: FreightQuote) => /^\s*(Carrier A|Carrier B)/i.test(q.courier)

const CARRIERS: Carrier[] = [
  {
    name: 'Freight broker 1', available: true,
    quote: async (input, orderId) => {
      const r = await callFreight<Priced>({ action: 'quote', order_id: orderId, ...input })
      return input.extras.includes('residential') ? { ...r, quotes: r.quotes.filter(deliversToHomes) } : r
    },
  },
  {
    name: 'Freight broker 2', available: true,
    quote: (input, orderId) => callFreight<Priced>({ action: 'broker2_quote', order_id: orderId, ...input }, 'Freight broker 2'),
  },
]

/**
 * Every carrier's answer, in a fixed order. A carrier that fails says why on
 * its own card; only a session that has ended stops the lot, since no carrier
 * can answer then. The Order is named so the function can refuse one that
 * isn't Measured or is No pallet.
 */
export async function getFreightQuotes(input: QuoteInput, orderId: string): Promise<CarrierQuotes[]> {
  return Promise.all(CARRIERS.map(async (c): Promise<CarrierQuotes> => {
    const base = { carrier: c.name, available: c.available }
    if (!c.available) return { ...base, quotes: [] }
    try {
      const r = await c.quote(input, orderId)
      const unpriced = r.unpriced_extras ?? []
      return { ...base, quotes: rankQuotes(r.quotes), ...(unpriced.length > 0 ? { unpriced } : {}) }
    } catch (e) {
      if (e instanceof FreightError && e.code === 'UNAUTHORIZED') throw e
      return { ...base, quotes: [], error: e instanceof FreightError ? e.message : `Couldn't get ${c.name} prices. Try again.` }
    }
  }))
}

/** The address book rarely changes, so it is fetched once per session. */
export function useAddressBook() {
  return useQuery<AddressBookEntry[], FreightError>({
    queryKey: ['freight-address-book'],
    queryFn: async () => (await callFreight<{ addresses: AddressBookEntry[] }>({ action: 'address_book' })).addresses,
    staleTime: Infinity,
  })
}

const SEARCH_RESULTS = 8
const normalise = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean)

/** Every word typed must appear in the name, suburb or postcode. */
export function searchAddressBook(rows: AddressBookEntry[], text: string): AddressBookEntry[] {
  const words = normalise(text)
  if (words.length === 0) return []
  const out: AddressBookEntry[] = []
  for (const r of rows) {
    const hay = `${r.name} ${r.suburb} ${r.postcode}`.toLowerCase()
    if (words.every((w) => hay.includes(w))) {
      out.push(r)
      if (out.length === SEARCH_RESULTS) break
    }
  }
  return out
}

export async function fetchSuburbs(q: string): Promise<Suburb[]> {
  return (await callFreight<{ suburbs: Suburb[] }>({ action: 'suburbs', q })).suburbs
}

/** Where this customer's last order went, to offer it again. */
export function useCustomerDestination(customerName: string) {
  const key = customerName.trim().toLowerCase()
  return useQuery({
    queryKey: ['customer-freight-destination', key],
    enabled: key !== '',
    queryFn: async (): Promise<Destination | null> => {
      const { data, error } = await supabase
        .from('customer_freight_destinations').select('destination').eq('customer_key', key).maybeSingle()
      if (error) throw error
      return (data?.destination as Destination | undefined) ?? null
    },
  })
}

export function useSaveOrderFreight() {
  return useMutation<RpcResult, Error, { orderId: string; input: QuoteInput; instructions: string; booking: FreightBooking }>({
    mutationFn: (v) => rpc('save_order_freight', {
      p_order: v.orderId, p_destination: v.input.destination, p_pallets: v.input.pallets, p_extras: v.input.extras,
      p_instructions: v.instructions, p_booking: v.booking,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['customer-freight-destination'] })
    },
  })
}
