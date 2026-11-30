import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { vi } from 'vitest'
import { FreightPanel } from './FreightPanel'
import { defaultPickupAt, FreightError, type AddressBookEntry, type CarrierQuotes, type Destination, type FreightQuote } from '../lib/freight'
import type { Order } from '../lib/orders'

const getFreightQuotes = vi.hoisted(() => vi.fn())
const save = vi.hoisted(() => vi.fn())
const createBroker2Job = vi.hoisted(() => vi.fn())
const recordJob = vi.hoisted(() => vi.fn())
const createBroker1Draft = vi.hoisted(() => vi.fn())
const recordDraft = vi.hoisted(() => vi.fn())
const customerDest = vi.hoisted(() => ({ current: { data: undefined } as unknown }))

const ROWS: AddressBookEntry[] = [
  { id: 11, name: 'Acme Cleaning', street: '1 Mill Rd', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175', contact: 'Dana Lee', phone: '03 9000 0000', email: 'dana@acme.test' },
]
const ACME: Destination = {
  source: 'address_book', broker1_location_id: 11, name: 'Acme Cleaning', street: '1 Mill Rd',
  suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175',
}

vi.mock('../lib/freight', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/freight')>()),
  getFreightQuotes,
  fetchSuburbs: vi.fn(),
  useAddressBook: () => ({ data: ROWS, error: null, isLoading: false }),
  useCustomerDestination: () => customerDest.current,
  useSaveOrderFreight: () => ({ mutateAsync: save }),
  createBroker2Job,
  useRecordBroker2Job: () => ({ mutateAsync: recordJob }),
  createBroker1Draft,
  useRecordBroker1Draft: () => ({ mutateAsync: recordDraft }),
}))

const quote = (over: Partial<FreightQuote> = {}): FreightQuote => ({
  courier: 'Carrier D', service: 'ACCT_A_STD', account: 'Kestrel Clean', days: 1,
  before_gst: 111.54, gst: 11.15, total: 122.7, ...over,
})
const broker2: CarrierQuotes = { carrier: 'Freight broker 2', available: false, quotes: [] }
const results = (quotes: FreightQuote[]): CarrierQuotes[] => [
  { carrier: 'Freight broker 1', available: true, quotes }, broker2,
]
const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1', customer_name: 'Acme', invoice_number: null, notes: null, created_at: '', status: 'wrapped',
  allocate_on: true, no_pallet: false, lines: [], weight_kg: 300, freight: null, ship_to: null, purchase_order: null, freight_company: null, carrier: null, booked_via: null, rebook_warning: null, ...over,
})

beforeEach(() => {
  getFreightQuotes.mockReset().mockResolvedValue(results([quote(), quote({ service: 'B', total: 130 }), quote({ service: 'C', total: 140 })]))
  save.mockReset().mockResolvedValue({ ok: true })
  createBroker2Job.mockReset().mockResolvedValue({ job_id: 6100107, consignment: null })
  recordJob.mockReset().mockResolvedValue({ ok: true })
  createBroker1Draft.mockReset().mockResolvedValue({ draft_id: 20013360, number: 'PC20013360' })
  recordDraft.mockReset().mockResolvedValue({ ok: true })
  customerDest.current = { data: undefined }
})

async function pickAcme() {
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}')
}
async function fillSizes() {
  await userEvent.type(screen.getByLabelText('Pallet 1 length in cm'), '117')
  await userEvent.type(screen.getByLabelText('Pallet 1 width in cm'), '117')
  await userEvent.type(screen.getByLabelText('Pallet 1 height in cm'), '100')
}
const go = () => userEvent.click(screen.getByRole('button', { name: 'Get quotes' }))
async function quoted() {
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  await screen.findByRole('button', { name: /freight broker 1/i })
}

// A standard pallet: its own 20 kg is filled in and added to the 300 kg of goods.
const PLAIN = { type: 'plain', length_cm: 117, width_cm: 117, height_cm: 100, pallet_kg: 20, weight_kg: 320 }

// What a fresh panel settles on its own: the next working morning, the usual goods, the customer's name.
const SENT = { pickup_at: defaultPickupAt(), item_description: 'Cleaning products' }
const BOOKING = { ...SENT, reference: 'Acme', reference2: '' }

test('the keyboard alone fills the form and Enter requests quotes and saves them', async () => {
  render(<FreightPanel order={order()} />)
  expect(screen.getByRole('combobox', { name: 'Deliver to' })).toHaveFocus()
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  await userEvent.keyboard('{Enter}')
  await userEvent.tab() // Change
  await userEvent.tab() // pallet type
  await userEvent.tab()
  await userEvent.keyboard('117')
  await userEvent.tab()
  await userEvent.keyboard('117')
  await userEvent.tab()
  await userEvent.keyboard('100{Enter}')
  const input = { destination: ACME, pallets: [PLAIN], extras: [], ...SENT }
  expect(save).toHaveBeenCalledWith({ orderId: 'o1', input, instructions: '', booking: BOOKING })
  expect(getFreightQuotes).toHaveBeenCalledWith(input, 'o1')
})

test('ticked extras are sent', async () => {
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await userEvent.click(screen.getByLabelText('Tail-lift'))
  await userEvent.click(screen.getByLabelText('Residential delivery'))
  await go()
  expect(getFreightQuotes).toHaveBeenCalledWith({ destination: ACME, pallets: [PLAIN], extras: ['tail_lift', 'residential'], ...SENT }, 'o1')
})

test('results show the lowest total; opening lists the options with the GST split', async () => {
  await quoted()
  const card = screen.getByRole('button', { name: /freight broker 1/i })
  expect(card).toHaveTextContent('from $122.70')
  expect(screen.getByRole('status')).toContainElement(card)
  await userEvent.click(card)
  expect(card).toHaveAttribute('aria-expanded', 'true')
  const list = screen.getByRole('list', { name: 'Freight broker 1 cheapest options' })
  const items = within(list).getAllByRole('listitem')
  expect(items).toHaveLength(3)
  for (const t of ['ACCT_A_STD', 'Kestrel Clean', '1 business day', 'before GST $111.54', 'GST $11.15', 'total $122.70']) {
    expect(items[0]).toHaveTextContent(t)
  }
})

test('a same-day quote reads "under 1 business day"', async () => {
  getFreightQuotes.mockResolvedValue(results([quote({ days: 0 })]))
  await quoted()
  await userEvent.click(screen.getByRole('button', { name: /freight broker 1/i }))
  expect(screen.getByText('under 1 business day')).toBeInTheDocument()
})

test('the Freight broker 2 card is inert', async () => {
  await quoted()
  const card = screen.getByText('Freight broker 2').closest('div[aria-disabled]')!
  expect(card).toHaveTextContent('Not implemented yet')
  expect(screen.queryByRole('button', { name: /freight broker 2/i })).toBeNull()
  await userEvent.click(card)
  expect(screen.queryByRole('list')).toBeNull()
})

test('no quotes says to check the portal', async () => {
  getFreightQuotes.mockResolvedValue(results([]))
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  expect(await screen.findByText('No prices came back for this delivery. Check it in the Freight broker 1 portal.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /freight broker 1/i })).toBeNull()
})

test('a failure that stops every carrier shows its message', async () => {
  getFreightQuotes.mockRejectedValue(new FreightError('UNAUTHORIZED', 'Your session has ended. Sign in again.'))
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  expect(await screen.findByRole('alert')).toHaveTextContent('Your session has ended. Sign in again.')
})

test('a blank height asks for the sizes and calls nothing', async () => {
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await userEvent.type(screen.getByLabelText('Pallet 1 length in cm'), '117')
  await userEvent.type(screen.getByLabelText('Pallet 1 width in cm'), '117')
  await go()
  expect(screen.getByRole('alert')).toHaveTextContent("Fill in every pallet's size and weight.")
  expect(screen.getByLabelText('Pallet 1 height in cm')).toHaveAttribute('aria-invalid', 'true')
  expect(save).not.toHaveBeenCalled()
  expect(getFreightQuotes).not.toHaveBeenCalled()
})

test('no destination asks where it is going and calls nothing', async () => {
  render(<FreightPanel order={order()} />)
  await fillSizes()
  await go()
  expect(screen.getByRole('alert')).toHaveTextContent("Choose where it's going.")
  expect(save).not.toHaveBeenCalled()
  expect(getFreightQuotes).not.toHaveBeenCalled()
})

test('editing a size clears the results', async () => {
  await quoted()
  await userEvent.type(screen.getByLabelText('Pallet 1 height in cm'), '5')
  expect(screen.queryByRole('button', { name: /freight broker 1/i })).toBeNull()
  expect(screen.queryByText('Not implemented yet')).toBeNull()
})

test('a reply that arrives after an edit is dropped', async () => {
  let resolve!: (v: CarrierQuotes[]) => void
  getFreightQuotes.mockReturnValue(new Promise((r) => { resolve = r }))
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  await userEvent.type(screen.getByLabelText('Pallet 1 height in cm'), '5')
  await act(async () => { resolve(results([quote()])) })
  expect(screen.queryByText(/from \$/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Get quotes' })).toBeEnabled()
})

test('a failed save still shows the prices, with a quiet note', async () => {
  save.mockResolvedValue({ ok: false, error_code: 'BAD_STATE' })
  await quoted()
  expect(await screen.findByText("These details weren't saved.")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /freight broker 1/i })).toHaveTextContent('from $122.70')
})

test('saved freight opens filled in with no results', () => {
  const p = { type: 'plain' as const, length_cm: 120, width_cm: 120, height_cm: 100, weight_kg: 150 }
  render(<FreightPanel order={order({ freight: { destination: ACME, measured: true, pallets: [p, { ...p, type: 'chep' }], extras: ['crane'] } })} />)
  expect(screen.getByText(/Acme Cleaning, 1 Mill Rd/)).toBeInTheDocument()
  expect(screen.getByLabelText('Pallet 1 length in cm')).toHaveValue(120)
  expect(screen.getByLabelText('Pallet 2 type')).toHaveValue('chep')
  expect(screen.getByLabelText('Crane truck')).toBeChecked()
  expect(screen.queryByRole('button', { name: /freight broker 1/i })).toBeNull()
  expect(getFreightQuotes).not.toHaveBeenCalled()
})

test("opens with the warehouse's rows, weights estimated and editable, and a quote saves them with the weights", async () => {
  customerDest.current = { data: ACME }
  const warehouse = [{ type: 'chep' as const, length_cm: 117, width_cm: 117, height_cm: 100 }]
  render(<FreightPanel order={order({ freight: { destination: null, measured: true, pallets: warehouse, extras: [] } })} />)
  // No destination saved yet, so the customer's last one stands.
  expect(screen.getByText(/Acme Cleaning, 1 Mill Rd/)).toBeInTheDocument()
  expect(screen.getByLabelText('Pallet 1 type')).toHaveValue('chep')
  expect(screen.getByLabelText('Pallet 1 height in cm')).toHaveValue(100)
  expect(screen.getByLabelText('Pallet 1 empty pallet weight in kg')).toHaveValue(20)
  const weight = screen.getByLabelText('Pallet 1 weight in kg')
  expect(weight).toHaveValue(320)
  await userEvent.clear(weight)
  await userEvent.type(weight, '345')
  await go()
  expect(getFreightQuotes).toHaveBeenCalledWith(expect.objectContaining({ pallets: [{ ...PLAIN, type: 'chep', weight_kg: 345 }] }), 'o1')
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ pallets: [{ ...PLAIN, type: 'chep', weight_kg: 345 }] }) }))
})

test("the customer's last destination is offered when nothing is saved", () => {
  customerDest.current = { data: ACME }
  render(<FreightPanel order={order()} />)
  expect(screen.getByText(/Acme Cleaning, 1 Mill Rd/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
})

const ON_INVOICE = { name: 'Acme Cleaning Pty Ltd', street: '1 Mill Road', suburb: 'Dandenong South', state: 'VIC', postcode: '3175' }
const invoiceNote = () => within(screen.getByLabelText('invoice address'))

test('an invoice address in the address book is filled in as that entry, and says so', async () => {
  customerDest.current = { data: { source: 'suburb', suburb: 'ELSEWHERE', state: 'NSW', postcode: '2000' } }
  render(<FreightPanel order={order({ ship_to: ON_INVOICE })} />)
  expect(screen.getByText('Acme Cleaning, 1 Mill Rd, DANDENONG SOUTH VIC 3175')).toBeInTheDocument()
  expect(invoiceNote().getByText(/On the invoice: Acme Cleaning Pty Ltd, 1 Mill Road/)).toBeInTheDocument()
  expect(invoiceNote().getByText(/matched to the freight broker 1 address book/i)).toBeInTheDocument()

  await fillSizes()
  await go()
  await screen.findByRole('button', { name: /freight broker 1/i })
  expect(getFreightQuotes).toHaveBeenCalledWith(expect.objectContaining({ destination: ACME }), 'o1')
})

test('an invoice address that is not in the address book is priced to its suburb, with a warning', () => {
  render(<FreightPanel order={order({ ship_to: { ...ON_INVOICE, name: 'New Shop', street: '9 Far St', suburb: 'Lantern', state: 'NSW', postcode: '2165' } })} />)
  expect(screen.getByText('LANTERN NSW 2165')).toBeInTheDocument()
  expect(invoiceNote().getByText(/not in the freight broker 1 address book/i)).toBeInTheDocument()
})

test('the invoice address can be changed, and brought back', async () => {
  render(<FreightPanel order={order({ ship_to: ON_INVOICE })} />)
  await userEvent.click(screen.getByRole('button', { name: 'Change' }))
  expect(screen.getByRole('combobox', { name: 'Deliver to' })).toHaveValue('')
  expect(invoiceNote().queryByText(/matched to/i)).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Use the invoice address' }))
  expect(screen.getByText('Acme Cleaning, 1 Mill Rd, DANDENONG SOUTH VIC 3175')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Use the invoice address' })).toBeNull()
})

test('saved freight beats the invoice address', () => {
  const p = { type: 'plain' as const, length_cm: 120, width_cm: 120, height_cm: 100, weight_kg: 150 }
  const saved: Destination = { source: 'suburb', suburb: 'GEELONG', state: 'VIC', postcode: '3220' }
  render(<FreightPanel order={order({ ship_to: ON_INVOICE, freight: { destination: saved, measured: true, pallets: [p], extras: [] } })} />)
  expect(screen.getByText('GEELONG VIC 3220')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Use the invoice address' })).toBeInTheDocument()
})

test('an invoice address too thin to price only shows what was read', () => {
  render(<FreightPanel order={order({ ship_to: { name: '', street: '', suburb: 'Lantern', state: '', postcode: '' } })} />)
  expect(screen.getByRole('combobox', { name: 'Deliver to' })).toBeInTheDocument()
  expect(invoiceNote().getByText(/not enough of it to price/i)).toBeInTheDocument()
})

const bp = (over: Partial<FreightQuote> = {}) => quote({ courier: 'Carrier F', service: 'General', account: 'Business delivery', before_gst: 100, gst: 10, total: 110, ...over })

test('both carriers price side by side, and each opens its own options', async () => {
  getFreightQuotes.mockResolvedValue([
    { carrier: 'Freight broker 1', available: true, quotes: [quote()] },
    { carrier: 'Freight broker 2', available: true, quotes: [bp(), bp({ courier: 'Carrier E', total: 135.85 })] },
  ])
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  expect(await screen.findByRole('button', { name: /freight broker 1/i })).toHaveTextContent('from $122.70')
  const broker2Card = screen.getByRole('button', { name: /freight broker 2/i })
  expect(broker2Card).toHaveTextContent('from $110.00')

  await userEvent.click(broker2Card)
  const list = within(screen.getByRole('list', { name: 'Freight broker 2 cheapest options' }))
  expect(list.getByText('Carrier F · General')).toBeInTheDocument()
  expect(list.getByText('Carrier E · General')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'Freight broker 1 cheapest options' })).toBeNull()
})

test("one carrier failing says so on its own card and keeps the other's prices", async () => {
  getFreightQuotes.mockResolvedValue([
    { carrier: 'Freight broker 1', available: true, quotes: [quote()] },
    { carrier: 'Freight broker 2', available: true, quotes: [], error: "Freight broker 2 doesn't know NOWHERE VIC 3999. Check the suburb and postcode." },
  ])
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  expect(await screen.findByRole('button', { name: /freight broker 1/i })).toBeInTheDocument()
  expect(screen.getByText(/Freight broker 2 doesn't know NOWHERE VIC 3999/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /freight broker 2/i })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a card names the extras its prices leave out', async () => {
  getFreightQuotes.mockResolvedValue([
    { carrier: 'Freight broker 1', available: true, quotes: [quote()] },
    { carrier: 'Freight broker 2', available: true, quotes: [bp()], unpriced: ['hand_unload', 'crane'] },
  ])
  render(<FreightPanel order={order()} />)
  await pickAcme()
  await fillSizes()
  await go()
  expect(await screen.findByRole('button', { name: /freight broker 2/i })).toHaveTextContent("Doesn't price: Hand unload, Crane truck")
})

const box = () => screen.getByRole('textbox', { name: 'Special instructions' })

test('special instructions are saved with the quote and do not clear the prices', async () => {
  await quoted()
  await userEvent.type(box(), 'Call before delivery')
  expect(screen.getByRole('button', { name: /freight broker 1/i })).toBeInTheDocument()
  expect(getFreightQuotes).toHaveBeenCalledTimes(1)
  await userEvent.tab()
  expect(save).toHaveBeenLastCalledWith({ orderId: 'o1', input: { destination: ACME, pallets: [PLAIN], extras: [] }, instructions: 'Call before delivery', booking: BOOKING })
  // Leaving it again unchanged saves nothing more.
  await userEvent.click(box())
  await userEvent.tab()
  expect(save).toHaveBeenCalledTimes(2)
})

test('instructions typed before the form is complete wait for Get quotes', async () => {
  render(<FreightPanel order={order()} />)
  await userEvent.type(box(), 'Gate 3')
  await userEvent.tab()
  expect(save).not.toHaveBeenCalled()
  await pickAcme()
  await fillSizes()
  await go()
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ instructions: 'Gate 3' }))
  expect(getFreightQuotes.mock.calls[0][0]).not.toHaveProperty('instructions')
})

test('saved instructions come back, and the order notes are offered only into an empty box', async () => {
  const freight = { destination: ACME, measured: true, pallets: [PLAIN as never], extras: [], instructions: 'Forklift on site' }
  const { unmount } = render(<FreightPanel order={order({ freight, notes: 'Ring Sam first' })} />)
  expect(box()).toHaveValue('Forklift on site')
  expect(screen.queryByRole('button', { name: 'Use the order notes' })).toBeNull()
  unmount()

  render(<FreightPanel order={order({ notes: '  Ring Sam first ' })} />)
  expect(box()).toHaveValue('')
  await userEvent.click(screen.getByRole('button', { name: 'Use the order notes' }))
  expect(box()).toHaveValue('Ring Sam first')
})

test('the pick-up is sent to both carriers, and changing it clears the prices', async () => {
  await quoted()
  const pickup = screen.getByLabelText('Pick-up')
  expect(pickup).toHaveValue(SENT.pickup_at)
  await userEvent.clear(pickup)
  expect(screen.queryByRole('button', { name: /freight broker 1/i })).toBeNull()
  await go()
  expect(screen.getByRole('alert')).toHaveTextContent('Choose when it is picked up.')
  expect(getFreightQuotes).toHaveBeenCalledTimes(1)
})

test('a quote shows the day the carrier expects to deliver', async () => {
  getFreightQuotes.mockResolvedValue(results([quote({ eta: '2026-11-19' })]))
  await quoted()
  await userEvent.click(screen.getByRole('button', { name: /freight broker 1/i }))
  expect(screen.getByText('Expected Thu 19 Nov')).toBeInTheDocument()
})

test('the booking details default sensibly, save on leaving a box, and keep the prices', async () => {
  await quoted()
  expect(screen.getByLabelText('Freight broker 2 item description')).toHaveValue('Cleaning products')
  expect(screen.getByLabelText('Reference')).toHaveValue('Acme')
  expect(screen.getByLabelText('Freight broker 1 second reference')).toHaveValue('')
  await userEvent.type(screen.getByLabelText('Freight broker 1 second reference'), 'PO 77')
  await userEvent.tab()
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ booking: { ...BOOKING, reference2: 'PO 77' } }))
  expect(screen.getByRole('button', { name: /freight broker 1/i })).toBeInTheDocument()
  expect(getFreightQuotes).toHaveBeenCalledTimes(1)
})

test('saved booking details come back, a cleared reference stays cleared, and a past pick-up starts again', () => {
  const freight = { destination: ACME, measured: true, pallets: [PLAIN as never], extras: [], booking: { pickup_at: '2020-01-06T10:30', item_description: 'Samples' } }
  render(<FreightPanel order={order({ freight })} />)
  expect(screen.getByLabelText('Freight broker 2 item description')).toHaveValue('Samples')
  expect(screen.getByLabelText('Reference')).toHaveValue('')
  expect(screen.getByLabelText('Pick-up')).toHaveValue(SENT.pickup_at)
})

test('an address-book destination shows who Freight broker 1 has there, for checking', async () => {
  render(<FreightPanel order={order()} />)
  expect(screen.queryByLabelText('receiver contact')).toBeNull()
  await pickAcme()
  expect(screen.getByLabelText('receiver contact')).toHaveTextContent('Freight broker 1 has for this address: Dana Lee · 03 9000 0000 · dana@acme.test. Check it before booking.')
})

// ---- Creating a Freight broker 2 job from a quote ----
const BOOK = { carrier_id: 23, service_code: 'GEN', job_type: 2 } as const
const bpQuote = (over: Partial<FreightQuote> = {}) =>
  quote({ courier: 'Carrier F', service: 'General', account: 'Business delivery', total: 110, book: BOOK, ...over })
const withBroker2 = (quotes: FreightQuote[] = [bpQuote()]): CarrierQuotes[] => [
  { carrier: 'Freight broker 1', available: true, quotes: [quote()] }, { carrier: 'Freight broker 2', available: true, quotes },
]
async function broker2Open(o: Order = order()) {
  getFreightQuotes.mockResolvedValue(withBroker2())
  render(<FreightPanel order={o} />)
  await pickAcme()
  await fillSizes()
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 2/i }))
}

test('a Freight broker 2 quote makes a pending job only after a second, confirming press', async () => {
  await broker2Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  expect(createBroker2Job).not.toHaveBeenCalled()
  const ask = screen.getByRole('group', { name: 'Create a Freight broker 2 job with Carrier F General' })
  expect(ask).toHaveTextContent('Nothing is charged')
  await userEvent.click(within(ask).getByRole('button', { name: 'Create job' }))

  expect(createBroker2Job).toHaveBeenCalledTimes(1)
  expect(createBroker2Job).toHaveBeenCalledWith({
    destination: ACME, pallets: [PLAIN], extras: [], ...SENT, service: BOOK,
    contact: { name: 'Dana Lee', phone: '03 9000 0000', email: 'dana@acme.test' }, reference: 'Acme', instructions: '',
  })
  expect(await screen.findByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent('Freight broker 2 job 6100107')
  expect(screen.getByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent("despatch it under Pending jobs on Freight broker 2's website")
  expect(recordJob).toHaveBeenCalledWith({ orderId: 'o1', job: { job_id: 6100107, courier: 'Carrier F', service: 'General', pickup_at: SENT.pickup_at } })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('Cancel backs out without making a job', async () => {
  await broker2Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(createBroker2Job).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Create Freight broker 2 job' })).toBeInTheDocument()
})

test('Freight broker 1 quotes and a Freight broker 2 quote without its carrier id offer no job', async () => {
  getFreightQuotes.mockResolvedValue(withBroker2([bpQuote({ book: undefined })]))
  render(<FreightPanel order={order()} />)
  await pickAcme(); await fillSizes(); await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 2/i }))
  expect(screen.queryByRole('button', { name: 'Create Freight broker 2 job' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /freight broker 1/i }))
  expect(screen.queryByRole('button', { name: 'Create Freight broker 2 job' })).toBeNull()
})

test('a destination with no street address offers no job and says why', async () => {
  getFreightQuotes.mockResolvedValue(withBroker2())
  const typed: Destination = { source: 'suburb', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' }
  render(<FreightPanel order={order({ freight: { destination: typed, measured: true, pallets: [PLAIN as never], extras: [] } })} />)
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 2/i }))
  expect(screen.queryByRole('button', { name: 'Create Freight broker 2 job' })).toBeNull()
  expect(screen.getByText(/A Freight broker 2 job needs a street address/)).toBeInTheDocument()
})

test("Freight broker 2's refusal is shown and no job is recorded", async () => {
  createBroker2Job.mockRejectedValue(new FreightError('REJECTED', 'Carrier not available'))
  await broker2Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  await userEvent.click(screen.getByRole('button', { name: 'Create job' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Carrier not available')
  expect(recordJob).not.toHaveBeenCalled()
  expect(screen.queryByRole('status', { name: 'Freight broker 2 job' })).toBeNull()
})

test('a job whose number could not be saved is still shown, with a warning to write it down', async () => {
  recordJob.mockResolvedValue({ ok: false, error_code: 'NO_FREIGHT' })
  await broker2Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  await userEvent.click(screen.getByRole('button', { name: 'Create job' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("Freight broker 2 job 6100107 was made, but its number wasn't saved on this order. Write it down.")
  expect(screen.getByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent('Freight broker 2 job 6100107')
})

test('an order that already has a job shows it, and warns before making another', async () => {
  const saved = {
    destination: ACME, measured: true, pallets: [PLAIN as never], extras: [],
    broker2_job: { job_id: 555, courier: 'Carrier F', service: 'General', created_at: '2026-11-19T03:00:00Z' },
  }
  getFreightQuotes.mockResolvedValue(withBroker2())
  render(<FreightPanel order={order({ freight: saved })} />)
  expect(screen.getByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent('Freight broker 2 job 555')
  expect(screen.getByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent('Made Thu 19 Nov')
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 2/i }))
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  expect(screen.getByText('This order already has Freight broker 2 job 555. This makes another one.')).toBeInTheDocument()
})

test('changing the delivery withdraws the offer to create a job', async () => {
  await broker2Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 2 job' }))
  await userEvent.click(screen.getByLabelText('Tail-lift'))
  expect(screen.queryByRole('button', { name: 'Create job' })).toBeNull()
  expect(createBroker2Job).not.toHaveBeenCalled()
})

// ---- Creating a Freight broker 1 draft from a quote ----
const ROUTE = { carrier_id: 923, service_id: 5072, account_id: 27156, company_account_id: 187844 }
const pnQuote = (over: Partial<FreightQuote> = {}) => quote({ courier: 'Carrier A', service: 'Express', draft: ROUTE, ...over })
async function broker1Open(o: Order = order()) {
  getFreightQuotes.mockResolvedValue([{ carrier: 'Freight broker 1', available: true, quotes: [pnQuote()] }, { carrier: 'Freight broker 2', available: true, quotes: [bpQuote()] }])
  render(<FreightPanel order={o} />)
  await pickAcme()
  await fillSizes()
  await userEvent.type(screen.getByLabelText('Freight broker 1 second reference'), 'PO 77')
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 1/i }))
}

test('a Freight broker 1 quote makes a draft only after a second, confirming press', async () => {
  await broker1Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 1 draft' }))
  expect(createBroker1Draft).not.toHaveBeenCalled()
  const ask = screen.getByRole('group', { name: 'Create a Freight broker 1 draft with Carrier A Express' })
  expect(ask).toHaveTextContent("Nothing is booked and the carrier isn't told until it is converted in Freight broker 1.")
  await userEvent.click(within(ask).getByRole('button', { name: 'Create draft' }))

  expect(createBroker1Draft).toHaveBeenCalledTimes(1)
  expect(createBroker1Draft).toHaveBeenCalledWith({
    destination: ACME, pallets: [PLAIN], extras: [], ...SENT, service: ROUTE, reference: 'Acme', reference2: 'PO 77', instructions: '',
  })
  const note = await screen.findByRole('status', { name: 'Freight broker 1 draft' })
  expect(note).toHaveTextContent('Freight broker 1 draft PC20013360')
  expect(note).toHaveTextContent('convert it under Pending consignments in Freight broker 1')
  expect(recordDraft).toHaveBeenCalledWith({ orderId: 'o1', draft: { draft_id: 20013360, number: 'PC20013360', courier: 'Carrier A', service: 'Express', pickup_at: SENT.pickup_at } })
  expect(createBroker2Job).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a Freight broker 1 quote without its route ids, or to a typed suburb, offers no draft', async () => {
  getFreightQuotes.mockResolvedValue(results([pnQuote({ draft: undefined })]))
  const { unmount } = render(<FreightPanel order={order()} />)
  await pickAcme(); await fillSizes(); await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 1/i }))
  expect(screen.queryByRole('button', { name: 'Create Freight broker 1 draft' })).toBeNull()
  unmount()

  getFreightQuotes.mockResolvedValue(results([pnQuote()]))
  const typed: Destination = { source: 'suburb', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' }
  render(<FreightPanel order={order({ freight: { destination: typed, measured: true, pallets: [PLAIN as never], extras: [] } })} />)
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /freight broker 1/i }))
  expect(screen.queryByRole('button', { name: 'Create Freight broker 1 draft' })).toBeNull()
  expect(screen.getByText(/A Freight broker 1 draft needs an address-book destination/)).toBeInTheDocument()
})

test("Freight broker 1's refusal is shown and no draft is recorded", async () => {
  createBroker1Draft.mockRejectedValue(new FreightError('REJECTED', 'Carrier not available'))
  await broker1Open()
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 1 draft' }))
  await userEvent.click(screen.getByRole('button', { name: 'Create draft' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Carrier not available')
  expect(recordDraft).not.toHaveBeenCalled()
  expect(screen.queryByRole('status', { name: 'Freight broker 1 draft' })).toBeNull()
})

test('a saved draft and a saved job both show, each warning before another of its own kind', async () => {
  const saved = {
    destination: ACME, measured: true, pallets: [PLAIN as never], extras: [],
    broker2_job: { job_id: 555 }, broker1_draft: { draft_id: 9, number: 'PC9', created_at: '2026-11-19T03:00:00Z' },
  }
  getFreightQuotes.mockResolvedValue([{ carrier: 'Freight broker 1', available: true, quotes: [pnQuote()] }, { carrier: 'Freight broker 2', available: true, quotes: [bpQuote()] }])
  render(<FreightPanel order={order({ freight: saved })} />)
  expect(screen.getByRole('status', { name: 'Freight broker 1 draft' })).toHaveTextContent('Freight broker 1 draft PC9')
  expect(screen.getByRole('status', { name: 'Freight broker 2 job' })).toHaveTextContent('Freight broker 2 job 555')
  await go()
  await userEvent.click(await screen.findByRole('button', { name: /^freight broker 1/i }))
  await userEvent.click(screen.getByRole('button', { name: 'Create Freight broker 1 draft' }))
  expect(screen.getByText('This order already has Freight broker 1 draft PC9. This makes another one.')).toBeInTheDocument()
})

test('the second reference starts as the order’s customer PO when nothing is saved', async () => {
  render(<FreightPanel order={order({ purchase_order: 'PV317044' })} />)
  await pickAcme()
  await fillSizes()
  await go()
  await screen.findByRole('button', { name: /freight broker 1/i })
  expect(screen.getByLabelText('Freight broker 1 second reference')).toHaveValue('PV317044')
})

test('a saved second reference wins over the customer PO, even a blank one', async () => {
  const savedWith = (reference2: string) => ({
    destination: ACME, measured: true, pallets: [PLAIN as never], extras: [],
    booking: { ...SENT, reference: 'Acme', reference2 },
  })
  const { unmount } = render(<FreightPanel order={order({ purchase_order: 'PV317044', freight: savedWith('Priya 20/11') })} />)
  await go()
  await screen.findByRole('button', { name: /freight broker 1/i })
  expect(screen.getByLabelText('Freight broker 1 second reference')).toHaveValue('Priya 20/11')
  unmount()

  render(<FreightPanel order={order({ purchase_order: 'PV317044', freight: savedWith('') })} />)
  await go()
  await screen.findByRole('button', { name: /freight broker 1/i })
  expect(screen.getByLabelText('Freight broker 1 second reference')).toHaveValue('')
})
