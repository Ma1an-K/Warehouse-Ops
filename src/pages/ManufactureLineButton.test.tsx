import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ManufactureLineButton } from './ManufactureLineButton'

const record = vi.fn()
vi.mock('../lib/manufacturing', () => ({ useRecordManufacture: () => ({ mutateAsync: record, isPending: false }) }))

const props = {
  productId: 'p1', productName: 'Neutral Floor Wash', sizeCode: '5L',
  shortfall: 6, inStock: 0,
  orderId: 'o1', customerName: 'Kingsmere Supply Partners', invoiceNumber: 'INV-1042',
}

beforeEach(() => { record.mockReset(); record.mockResolvedValue({ ok: true, allocated: 6, to_stock: 0 }) })

test('renders nothing when there is no shortfall', () => {
  const { container } = render(<ManufactureLineButton {...props} shortfall={0} />)
  expect(container).toBeEmptyDOMElement()
})

test('the confirm names the amount, product, size and customer', async () => {
  render(<ManufactureLineButton {...props} />)
  await userEvent.click(screen.getByRole('button', { name: /manufacture 6/i }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(/6 × Neutral Floor Wash 5L/)
  expect(dialog).toHaveTextContent(/Kingsmere Supply Partners \(INV-1042\)/)
})

test('confirming manufactures the shortfall and allocates it to that order', async () => {
  render(<ManufactureLineButton {...props} />)
  await userEvent.click(screen.getByRole('button', { name: /manufacture 6/i }))
  await userEvent.click(screen.getByRole('button', { name: /^manufacture$/i }))
  await waitFor(() => expect(record).toHaveBeenCalledWith({
    product_id: 'p1', size_code: '5L', qty: 6, order_ids: ['o1'],
  }))
})

test('the confirm mentions live stock when there is some', async () => {
  render(<ManufactureLineButton {...props} inStock={6} />)
  await userEvent.click(screen.getByRole('button', { name: /manufacture 6/i }))
  expect(screen.getByRole('dialog')).toHaveTextContent(/6 already in live stock — wrapping this order would use those instead/i)
})

test('cancelling manufactures nothing', async () => {
  render(<ManufactureLineButton {...props} />)
  await userEvent.click(screen.getByRole('button', { name: /manufacture 6/i }))
  await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
  expect(record).not.toHaveBeenCalled()
})

test('a STALE_PLAN response reports why', async () => {
  record.mockResolvedValue({ ok: false, error_code: 'STALE_PLAN', order_id: 'o1', customer_name: 'Kingsmere Supply Partners', invoice_number: 'INV-1042', reason: 'already_full' })
  render(<ManufactureLineButton {...props} />)
  await userEvent.click(screen.getByRole('button', { name: /manufacture 6/i }))
  await userEvent.click(screen.getByRole('button', { name: /^manufacture$/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/has already been filled by someone else/i)
})
