import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QuickAllocateButton } from './QuickAllocateButton'

const allocate = vi.fn()
vi.mock('../lib/orders', async (orig) => ({
  ...(await orig<typeof import('../lib/orders')>()),
  useAllocateFromStock: () => ({ mutateAsync: allocate, isPending: false }),
}))

const props = {
  orderId: 'o1', productId: 'p1', productName: 'Neutral Floor Wash', sizeCode: '5L',
  customerName: 'Kingsmere Supply Partners', invoiceNumber: 'INV-1',
}

const openDialog = async () => userEvent.click(screen.getByRole('button', { name: /allocate from stock/i }))
const confirm = async () => userEvent.click(screen.getByRole('button', { name: /^allocate$/i }))

beforeEach(() => { allocate.mockReset(); allocate.mockResolvedValue({ ok: true, allocated: 4, still_short: 0 }) })

test('confirms first, then sends only the line identity — the database decides the amount', async () => {
  render(<QuickAllocateButton {...props} inStock={10} shortfall={4} />)
  await openDialog()
  expect(screen.getByRole('dialog')).toHaveTextContent(/4 × Neutral Floor Wash 5L.*to Kingsmere Supply Partners \(INV-1\)/)
  expect(allocate).not.toHaveBeenCalled()   // nothing moves until it is confirmed
  await confirm()
  await waitFor(() => expect(allocate).toHaveBeenCalledWith({
    orderId: 'o1', product_id: 'p1', size_code: '5L',
  }))
})

test('a shelf that cannot cover the line says what will still be short', async () => {
  render(<QuickAllocateButton {...props} inStock={3} shortfall={10} />)
  await openDialog()
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(/3 × Neutral Floor Wash 5L/)
  expect(dialog).toHaveTextContent('The line still needs 7 after this.')
})

test('cancelling moves nothing', async () => {
  render(<QuickAllocateButton {...props} inStock={10} shortfall={4} />)
  await openDialog()
  await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(allocate).not.toHaveBeenCalled()
})

test('is absent when the shelf is empty or the line is already full', () => {
  const { rerender, container } = render(<QuickAllocateButton {...props} inStock={0} shortfall={4} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<QuickAllocateButton {...props} inStock={10} shortfall={0} />)
  expect(container).toBeEmptyDOMElement()
})

test('a shelf emptied by someone else says so rather than failing silently', async () => {
  allocate.mockResolvedValue({ ok: false, error_code: 'NO_STOCK', short: 4 })
  render(<QuickAllocateButton {...props} inStock={10} shortfall={4} />)
  await openDialog()
  await confirm()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nothing left in live stock')
})
