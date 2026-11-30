import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UploadOrderPage } from './UploadOrderPage'
import { ScanError, type ScannedOrder } from '../lib/scan'

const scan = vi.fn()
const create = vi.fn().mockResolvedValue({ ok: true, order_id: 'o1' })
vi.mock('../lib/scan', async (orig) => ({
  ...(await orig<typeof import('../lib/scan')>()),
  useScanOrder: () => ({ mutateAsync: scan, isPending: false }),
}))
vi.mock('../lib/orders', () => ({ useCreateOrder: () => ({ mutateAsync: create, isPending: false }) }))
vi.mock('../lib/products', () => ({
  useProducts: () => ({ data: [
    { id: 'p1', name: 'Neutral Floor Wash', colour_hex: null, company: 'KC', sizes: ['5L', '1L'] },
    { id: 'p2', name: 'Heavy Duty Solvent', colour_hex: null, company: 'KC', sizes: ['5L'] },
    { id: 'p3', name: 'Hard Surface Redgum', colour_hex: null, company: 'KC', sizes: ['5L'] },
  ] }),
}))
const navigate = vi.fn()
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }))

const SCANNED: ScannedOrder = {
  client_name: 'Harbourline Cleaning Supplies', invoice_no: '00041207', notes: 'Handwritten: REAR DOCK', ship_to: null, purchase_order: '',
  lines: [
    { name: 'neutral floor wash', size_code: '5L', qty: 5 }, // matches p1 case-insensitively
    { name: 'Heavy  Duty', size_code: '5L', qty: 10 },      // matches p2 after collapsing spaces
    { name: 'Toilet Bowl Gel', size_code: '5L', qty: 5 },       // not in the catalogue
  ],
}

const png = () => new File([new Uint8Array([1, 2, 3])], 'invoice.png', { type: 'image/png' })

// The review screen picks products from a searchable panel and sizes from pills,
// so a line is addressed through its own group rather than by form-control value.
const productTrigger = (i: number) => screen.getByRole('button', { name: `product ${i}` })
async function pickProduct(i: number, name: RegExp | string) {
  await userEvent.click(productTrigger(i))
  await userEvent.click(screen.getByRole('option', { name }))
}
// A resolved line arrives collapsed, so its editor has to be opened first.
const expandLine = (i: number) => userEvent.click(screen.getByRole('button', { name: `expand line ${i}` }))
const sizes = (i: number) => within(screen.getByRole('group', { name: `size ${i}` }))
const chosenSize = (i: number) => sizes(i).queryByRole('button', { pressed: true })
async function pickAndScan() {
  await userEvent.upload(screen.getByLabelText('order image'), png())
  await userEvent.click(screen.getByRole('button', { name: /scan order/i }))
}

beforeEach(() => { scan.mockReset(); create.mockClear(); navigate.mockClear(); scan.mockResolvedValue(SCANNED) })

test('scan is disabled until an image is chosen, and says why', async () => {
  render(<UploadOrderPage />)
  const submit = screen.getByRole('button', { name: /choose an image first/i })
  expect(submit).toBeDisabled()
  expect(screen.getByText(/about 20 seconds/i)).toBeInTheDocument()

  await userEvent.upload(screen.getByLabelText('order image'), png())
  expect(screen.getByRole('button', { name: /scan order/i })).toBeEnabled()
  expect(screen.getByText(/invoice\.png/)).toBeInTheDocument()
})

test('allocation is a yes/no choice, defaulting to yes', async () => {
  render(<UploadOrderPage />)
  const group = screen.getByRole('group', { name: /allocate from live stock/i })
  expect(within(group).getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true')

  await userEvent.click(within(group).getByRole('button', { name: 'No' }))
  await userEvent.upload(screen.getByLabelText('order image'), png())
  await userEvent.click(screen.getByRole('button', { name: /scan order/i }))
  await waitFor(() => expect(scan).toHaveBeenCalledWith({ file: expect.any(File), allocate: false }))
})

test('a manual order can be started from the same screen', async () => {
  render(<UploadOrderPage />)
  await userEvent.click(screen.getByRole('button', { name: /manual order/i }))
  expect(screen.getByRole('heading', { name: /new order/i })).toBeInTheDocument()
  expect(screen.getByLabelText('customer')).toBeInTheDocument()
})

test('sends the file and the allocate flag', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  await waitFor(() => expect(scan).toHaveBeenCalledWith({ file: expect.any(File), allocate: true }))
})

test('review pre-fills the order and resolves products by normalised exact match', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByLabelText('customer')).toHaveValue('Harbourline Cleaning Supplies')
  expect(screen.getByLabelText('invoice')).toHaveValue('00041207')
  expect(screen.getByLabelText('notes')).toHaveValue('Handwritten: REAR DOCK')
  // Collapsed, a line says what it is without being opened.
  expect(screen.getByRole('group', { name: 'line 1' })).toHaveTextContent(/Neutral Floor Wash · 5L × 5 boxes/)
  await expandLine(1)
  expect(productTrigger(1)).toHaveTextContent('Neutral Floor Wash') // matched from lower case
  expect(screen.getByLabelText('quantity 1')).toHaveValue(5)
  await expandLine(2)
  expect(productTrigger(2)).toHaveTextContent('Heavy Duty Solvent')     // "Heavy  Duty"
  expect(chosenSize(2)).toHaveTextContent('5L')
})

test('an unmatched name is left blank, flagged with the scanned text, and blocks submit', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('button', { name: 'product 3' })
  expect(productTrigger(3)).toHaveTextContent('Choose a product')
  expect(screen.getByText(/Unknown product: "Toilet Bowl Gel"/i)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  expect(screen.getByRole('alert')).toHaveTextContent('Pick a product for every line before creating the order.')
  expect(create).not.toHaveBeenCalled()
})

test('resolving the last line allows submit, which creates the order and leaves for /orders', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('button', { name: 'product 3' })
  await pickProduct(3, 'Neutral Floor Wash')
  await userEvent.click(sizes(3).getByRole('button', { name: '1L' }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith({
    customer: 'Harbourline Cleaning Supplies', invoice: '00041207', notes: 'Handwritten: REAR DOCK', allocate: true,
    lines: [
      { product_id: 'p1', size_code: '5L', qty: 5, empty: false },
      { product_id: 'p2', size_code: '5L', qty: 10, empty: false },
      { product_id: 'p1', size_code: '1L', qty: 5, empty: false },
    ],
    shipTo: null,
    purchaseOrder: null,
  }))
  expect(navigate).toHaveBeenCalledWith('/orders')
})

test('a line can be removed before submitting', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  await userEvent.click(await screen.findByRole('button', { name: /remove line 3/i }))
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    lines: [{ product_id: 'p1', size_code: '5L', qty: 5, empty: false }, { product_id: 'p2', size_code: '5L', qty: 10, empty: false }],
  })))
})

test.each([
  ['NOT_CONFIGURED', /the one thing this demo cannot do/i],
  ['NETWORK', /Couldn't reach the scanner/i],
  ['BAD_RESPONSE', /returned something unexpected/i],
  ['HTTP', /couldn't process that image/i],
])('a %s failure shows its message and keeps the photo', async (code, re) => {
  scan.mockRejectedValue(new ScanError(code as 'NETWORK'))
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByRole('alert')).toHaveTextContent(re)
  expect(screen.getByText(/invoice\.png/)).toBeInTheDocument() // image retained for retry
  expect(screen.getByRole('button', { name: /scan order/i })).toBeEnabled()
})

test('a scanned "<product> Empty" resolves to the base product with the flag set', async () => {
  scan.mockResolvedValue({
    client_name: 'Executive Distributors', invoice_no: '00009064', notes: '',
    lines: [
      { name: 'Neutral Floor Wash Empty', size_code: '750ml', qty: 2 },
      { name: 'Heavy Duty Solvent', size_code: '5L', qty: 10 },
    ],
  })
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('group', { name: 'line 1' })
  await expandLine(1); await expandLine(2)
  expect(productTrigger(1)).toHaveTextContent('Neutral Floor Wash') // base name resolved
  expect(screen.getByLabelText('empty 1')).toBeChecked()
  expect(screen.getByLabelText('empty 2')).not.toBeChecked()
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    lines: [
      { product_id: 'p1', size_code: '750ml', qty: 2, empty: true },
      { product_id: 'p2', size_code: '5L', qty: 10, empty: false },
    ],
  })))
})

test('a fuzzy-matched name is pre-selected with no warning', async () => {
  scan.mockResolvedValue({
    client_name: 'Kingsmere Supply Partners', invoice_no: 'INV-9', notes: '',
    // the scanner's wording is longer than the catalogue's
    lines: [{ name: 'Neutral Floor Wash Cleaner', size_code: '5L', qty: 3 }],
  })
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('group', { name: 'line 1' })
  await expandLine(1)
  expect(productTrigger(1)).toHaveTextContent('Neutral Floor Wash')
  expect(screen.queryByText(/Unknown product/i)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('an unresolved line leads with the scanned name and still blocks submit', async () => {
  scan.mockResolvedValue({
    client_name: 'Kingsmere Supply Partners', invoice_no: 'INV-9', notes: '',
    lines: [{ name: 'Mystery Goo', size_code: '5L', qty: 1 }],
  })
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByText(/Unknown product: "Mystery Goo"/i)).toBeInTheDocument()
  expect(productTrigger(1)).toHaveTextContent('Choose a product')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  expect(screen.getByRole('alert')).toHaveTextContent('Pick a product for every line before creating the order.')
  expect(create).not.toHaveBeenCalled()
})

test('an empty-bottle name is stripped then fuzzy-matched', async () => {
  scan.mockResolvedValue({
    client_name: 'Kingsmere Supply Partners', invoice_no: 'INV-9', notes: '',
    lines: [{ name: 'Neutral Floor Wash Cleaner Empty', size_code: '1L', qty: 12 }],
  })
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('group', { name: 'line 1' })
  await expandLine(1)
  expect(productTrigger(1)).toHaveTextContent('Neutral Floor Wash')
  expect(screen.getByLabelText('empty 1')).toBeChecked()
  expect(screen.queryByText(/Unknown product/i)).toBeNull()
})

test('a line still missing a product opens itself; resolved lines stay closed', async () => {
  render(<UploadOrderPage />)
  await pickAndScan()
  await screen.findByRole('group', { name: 'line 3' })
  expect(screen.getByRole('button', { name: 'expand line 3' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'expand line 1' })).toHaveAttribute('aria-expanded', 'false')
  expect(productTrigger(3)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'product 1' })).toBeNull()
})

const ELLERY = { name: 'Ellery & Sons Pty Ltd', street: '12 Lantern St', suburb: 'Lantern', state: 'NSW', postcode: '2165' }
const shipTo = () => within(screen.getByRole('region', { name: 'ship to' }))

test('the scanned delivery address is shown, can be corrected, and goes with the order', async () => {
  scan.mockResolvedValue({ ...SCANNED, lines: SCANNED.lines.slice(0, 2), ship_to: ELLERY })
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByLabelText('ship to name')).toHaveValue('Ellery & Sons Pty Ltd')
  expect(screen.getByLabelText('ship to street')).toHaveValue('12 Lantern St')
  expect(screen.getByLabelText('ship to state')).toHaveValue('NSW')
  expect(shipTo().getByText(/read from the invoice/i)).toBeInTheDocument()

  const postcode = screen.getByLabelText('ship to postcode')
  await userEvent.clear(postcode)
  await userEvent.type(postcode, '2166')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    shipTo: { ...ELLERY, postcode: '2166' },
  })))
})

test('no scanned address says so, and one can be typed in', async () => {
  scan.mockResolvedValue({ ...SCANNED, lines: SCANNED.lines.slice(0, 2) })
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByLabelText('ship to suburb')).toHaveValue('')
  expect(shipTo().getByText(/didn't read a delivery address/i)).toBeInTheDocument()

  await userEvent.type(screen.getByLabelText('ship to suburb'), 'Lantern')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    shipTo: { name: '', street: '', suburb: 'Lantern', state: '', postcode: '' },
  })))
})

test('a Redgum scan that comes back as Heavy Duty Solvent is filed as Hard Surface Redgum', async () => {
  // Invoice 00009511: the scanner read "Hard Surface Cleaner 5L" and its alias list turned it into Heavy Duty Solvent.
  scan.mockResolvedValue({ ...SCANNED, client_name: 'Redgum Facility Services Pty Ltd', lines: [{ name: 'Heavy Duty Solvent', size_code: '5L', qty: 192 }] })
  render(<UploadOrderPage />)
  await pickAndScan()
  expect(await screen.findByRole('group', { name: 'line 1' })).toHaveTextContent(/Hard Surface Redgum · 5L × 192 boxes/)
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalled())
  expect(create.mock.calls[0][0].lines).toEqual([{ product_id: 'p3', size_code: '5L', qty: 192, empty: false }])
})

test('the scanned customer PO pre-fills its box on review and goes with the order', async () => {
  scan.mockResolvedValue({ ...SCANNED, lines: SCANNED.lines.slice(0, 2), purchase_order: 'PO618' })
  render(<UploadOrderPage />)
  await pickAndScan()
  const po = await screen.findByLabelText('customer po')
  expect(po).toHaveValue('PO618')
  expect(po).toHaveAttribute('maxLength', '50')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: 'PO618' })))
})

test('a scan without a PO leaves the box empty, and one can be typed in', async () => {
  scan.mockResolvedValue({ ...SCANNED, lines: SCANNED.lines.slice(0, 2) })
  render(<UploadOrderPage />)
  await pickAndScan()
  const po = await screen.findByLabelText('customer po')
  expect(po).toHaveValue('')
  await userEvent.type(po, 'PV311939')
  await userEvent.click(screen.getByRole('button', { name: /create order/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: 'PV311939' })))
})
