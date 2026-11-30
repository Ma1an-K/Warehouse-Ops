import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getSession = vi.fn()
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: (...a: unknown[]) => getSession(...a) } } }))

import {
  callFreight, createBroker2Job, createBroker1Draft, FreightError, getFreightQuotes, rankQuotes, searchAddressBook, TOP,
  type AddressBookEntry, type FreightQuote,
} from './freight'

const q = (over: Partial<FreightQuote>): FreightQuote => ({
  courier: 'Carrier H', service: 'Road', account: 'A', days: 2, before_gst: 100, gst: 10, total: 110, ...over,
})

describe('rankQuotes', () => {
  it('keeps the three lowest totals, ascending', () => {
    const out = rankQuotes([q({ total: 150 }), q({ total: 90 }), q({ total: 120 }), q({ total: 200 }), q({ total: 100 })])
    expect(TOP).toBe(3)
    expect(out.map((x) => x.total)).toEqual([90, 100, 120])
  })
  it('keeps two quotes with the same courier and service on different accounts', () => {
    const out = rankQuotes([q({ account: 'A', total: 100 }), q({ account: 'B', total: 105 })])
    expect(out.map((x) => x.account)).toEqual(['A', 'B'])
  })
  it('ranks on total, not before_gst', () => {
    const out = rankQuotes([q({ before_gst: 50, total: 200 }), q({ before_gst: 80, total: 150 })])
    expect(out.map((x) => x.total)).toEqual([150, 200])
  })
})

describe('getFreightQuotes', () => {
  const input = {
    destination: { source: 'suburb' as const, suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' },
    pallets: [{ type: 'plain' as const, length_cm: 120, width_cm: 120, height_cm: 100, weight_kg: 300 }],
    extras: [],
  }
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const reply = (status: number, body: unknown) =>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => body }))

  it('asks both carriers for this Order and lists Freight broker 1, then Freight broker 2, each ranked', async () => {
    const quotes = [q({ total: 300 }), q({ total: 100 }), q({ total: 200 }), q({ total: 400 })]
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ quotes }) })
    vi.stubGlobal('fetch', fetchMock)
    const out = await getFreightQuotes(input, 'o1')
    expect(out).toEqual([
      { carrier: 'Freight broker 1', available: true, quotes: rankQuotes(quotes) },
      { carrier: 'Freight broker 2', available: true, quotes: rankQuotes(quotes) },
    ])
    expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { action: 'quote', order_id: 'o1', ...input }, { action: 'broker2_quote', order_id: 'o1', ...input },
    ])
  })
  it('still lists Freight broker 1 first when there are no quotes', async () => {
    reply(200, { quotes: [] })
    const out = await getFreightQuotes(input, 'o1')
    expect(out[0]).toEqual({ carrier: 'Freight broker 1', available: true, quotes: [] })
  })
  it('passes on the extras a carrier did not price', async () => {
    reply(200, { quotes: [q({})], unpriced_extras: ['crane'] })
    expect((await getFreightQuotes(input, 'o1'))[1]).toMatchObject({ carrier: 'Freight broker 2', unpriced: ['crane'] })
  })
  it("keeps one carrier's prices when the other fails, with the reason in its own words", async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => (
      JSON.parse(init.body).action === 'quote'
        ? { ok: true, status: 200, json: async () => ({ quotes: [q({})] }) }
        : { ok: false, status: 422, json: async () => ({ error: 'BROKER2_REJECTED', message: "Freight broker 2 doesn't know NOWHERE VIC 3999." }) }
    )))
    const out = await getFreightQuotes(input, 'o1')
    expect(out[0]).toEqual({ carrier: 'Freight broker 1', available: true, quotes: [q({})] })
    expect(out[1]).toEqual({ carrier: 'Freight broker 2', available: true, quotes: [], error: "Freight broker 2 doesn't know NOWHERE VIC 3999." })
  })
  it('names the carrier that is not set up or cannot be reached', async () => {
    reply(503, { error: 'NOT_CONFIGURED' })
    expect((await getFreightQuotes(input, 'o1')).map((c) => c.error)).toEqual(["Freight broker 1 prices aren't set up yet.", "Freight broker 2 prices aren't set up yet."])
    reply(502, { error: 'UPSTREAM_UNREACHABLE' })
    expect((await getFreightQuotes(input, 'o1')).map((c) => c.error)).toEqual(["Couldn't reach Freight broker 1. Try again.", "Couldn't reach Freight broker 2. Try again."])
  })
  it('with Residential delivery ticked, keeps only Carriers A and B from Freight broker 1', async () => {
    const quotes = [q({ courier: 'Carrier D', total: 50 }), q({ courier: 'Carrier A', total: 90 }), q({ courier: 'Carrier B', total: 80 }), q({ courier: 'Carrier G', total: 60 })]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ quotes }) }))
    const [broker1, broker2] = await getFreightQuotes({ ...input, extras: ['residential'] }, 'o1')
    expect(broker1.quotes.map((x) => x.courier)).toEqual(['Carrier B', 'Carrier A'])
    // The rule is Freight broker 1's own; Freight broker 2 says for itself what it delivers.
    expect(broker2.quotes.map((x) => x.courier)).toEqual(['Carrier D', 'Carrier G', 'Carrier B'])
    expect((await getFreightQuotes(input, 'o1'))[0].quotes[0].courier).toBe('Carrier D')
  })
  it('stops altogether when the session has ended', async () => {
    reply(401, { error: 'UNAUTHORIZED' })
    await expect(getFreightQuotes(input, 'o1')).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})

describe('callFreight', () => {
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok-1' } } })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const reply = (status: number, body: unknown) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => body })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('posts to the freight function under the session token', async () => {
    const fetchMock = reply(200, { suburbs: [] })
    await expect(callFreight({ action: 'suburbs', q: 'dand' })).resolves.toEqual({ suburbs: [] })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://p.example/functions/v1/freight')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer tok-1')
    expect(JSON.parse(init.body)).toEqual({ action: 'suburbs', q: 'dand' })
  })
  it('maps 503 to NOT_CONFIGURED', async () => {
    reply(503, { error: 'NOT_CONFIGURED' })
    const e = await callFreight({}).catch((x) => x)
    expect(e).toBeInstanceOf(FreightError)
    expect(e).toMatchObject({ code: 'NOT_CONFIGURED', message: "Freight broker 1 prices aren't set up yet." })
  })
  it('maps 401 to UNAUTHORIZED', async () => {
    reply(401, { error: 'UNAUTHORIZED' })
    await expect(callFreight({})).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: 'Your session has ended. Sign in again.' })
  })
  it('maps 422 to REJECTED carrying the message', async () => {
    reply(422, { error: 'BROKER1_REJECTED', message: 'Invalid postcode' })
    await expect(callFreight({})).rejects.toMatchObject({ code: 'REJECTED', message: 'Invalid postcode' })
  })
  it('maps 502 to UNREACHABLE', async () => {
    reply(502, { error: 'UPSTREAM_UNREACHABLE' })
    await expect(callFreight({})).rejects.toMatchObject({ code: 'UNREACHABLE', message: "Couldn't reach Freight broker 1. Try again." })
  })
  it('maps a rejected fetch to UNREACHABLE', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(callFreight({})).rejects.toMatchObject({ code: 'UNREACHABLE' })
  })
  it('is UNAUTHORIZED without a session, and does not call fetch', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    const fetchMock = reply(200, {})
    await expect(callFreight({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('createBroker2Job', () => {
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok-1' } } })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  const request = {
    destination: { source: 'address_book' as const, broker1_location_id: 9, name: 'Acme', street: '1 Mill Rd', suburb: 'X', state: 'VIC', postcode: '3000' },
    pallets: [], extras: [], pickup_at: '2026-11-20T09:00', service: { carrier_id: 23, service_code: 'GEN', job_type: 2 as const }, contact: {},
  }
  const reply = (status: number, body: unknown) => {
    const f = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('asks the function for one job and passes its number back', async () => {
    const f = reply(200, { job_id: 77, consignment: null })
    await expect(createBroker2Job(request)).resolves.toEqual({ job_id: 77, consignment: null })
    expect(f).toHaveBeenCalledTimes(1)
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ action: 'broker2_create_job', service: request.service })
  })
  it("passes Freight broker 2's refusal on", async () => {
    reply(422, { error: 'BROKER2_REJECTED', message: 'Carrier not available' })
    await expect(createBroker2Job(request)).rejects.toMatchObject({ code: 'REJECTED', message: 'Carrier not available' })
  })
  it('says a job may exist when nothing confirmed it, and never says try again', async () => {
    const unconfirmed = { code: 'UNCONFIRMED', message: expect.stringContaining('Pending jobs') }
    reply(502, { error: 'JOB_UNCONFIRMED' })
    await expect(createBroker2Job(request)).rejects.toMatchObject(unconfirmed)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    await expect(createBroker2Job(request)).rejects.toMatchObject(unconfirmed)
    // A gateway timeout that never reached our function's own answer.
    reply(504, null)
    await expect(createBroker2Job(request)).rejects.toMatchObject(unconfirmed)
  })
  it('says try again only when the function says nothing was sent', async () => {
    reply(502, { error: 'UPSTREAM_UNREACHABLE' })
    await expect(createBroker2Job(request)).rejects.toMatchObject({ code: 'UNREACHABLE', message: "Couldn't reach Freight broker 2. Try again." })
  })
})

describe('createBroker1Draft', () => {
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok-1' } } })
    vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  const request = {
    destination: { source: 'address_book' as const, broker1_location_id: 9, suburb: 'X', state: 'VIC', postcode: '3000' },
    pallets: [], extras: [], pickup_at: '2026-11-20T09:00', service: { carrier_id: 1, service_id: 2, account_id: 3, company_account_id: 4 },
  }
  it('asks the function for one draft and passes its number back', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ draft_id: 7, number: 'PC7' }) })
    vi.stubGlobal('fetch', f)
    await expect(createBroker1Draft(request)).resolves.toEqual({ draft_id: 7, number: 'PC7' })
    expect(f).toHaveBeenCalledTimes(1)
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ action: 'broker1_create_draft', service: request.service })
  })
  it('says a draft may exist when nothing confirmed it, in Freight broker 1\'s words', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => ({ error: 'JOB_UNCONFIRMED' }) }))
    await expect(createBroker1Draft(request)).rejects.toMatchObject({ code: 'UNCONFIRMED', message: expect.stringContaining('Pending consignments in Freight broker 1') })
  })
})

describe('searchAddressBook', () => {
  const row = (id: number, name: string, suburb = 'FYSHWICK', postcode = '2609'): AddressBookEntry =>
    ({ id, name, street: '1 Test St', suburb, state: 'ACT', postcode })
  const rows = [row(1, "O'Marlow Cleaning Supplies"), row(2, 'Acme Pty Ltd', 'DANDENONG SOUTH', '3175'), row(3, 'Clean Co')]

  it('matches names ignoring case and extra spaces', () =>
    expect(searchAddressBook(rows, "  o'marlow  CLEAN").map((r) => r.id)).toEqual([1]))
  it('needs every word to match', () => expect(searchAddressBook(rows, 'acme clean')).toEqual([]))
  it('matches suburb and postcode', () => {
    expect(searchAddressBook(rows, 'dandenong').map((r) => r.id)).toEqual([2])
    expect(searchAddressBook(rows, '3175').map((r) => r.id)).toEqual([2])
  })
  it('returns nothing for empty text', () => {
    expect(searchAddressBook(rows, '')).toEqual([])
    expect(searchAddressBook(rows, '   ')).toEqual([])
  })
  it('never returns more than 8', () => {
    const many = Array.from({ length: 20 }, (_, i) => row(i, `Shop ${i}`))
    expect(searchAddressBook(many, 'shop')).toHaveLength(8)
  })
})
