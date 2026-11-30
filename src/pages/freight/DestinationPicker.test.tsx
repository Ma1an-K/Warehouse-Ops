import { useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DestinationPicker } from './DestinationPicker'
import { FreightError, type AddressBookEntry, type Destination, type Suburb } from '../../lib/freight'

const ROWS: AddressBookEntry[] = [
  { id: 11, name: 'Acme Cleaning', street: '1 Mill Rd', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' },
  { id: 12, name: 'Bright Hospitality', street: '22 Park St', suburb: 'RICHMOND', state: 'VIC', postcode: '3121' },
  { id: 13, name: 'Coastal Laundry', street: '9 Bay Ave', suburb: 'MANLY', state: 'NSW', postcode: '2095' },
]

const book = vi.hoisted(() => ({ current: { data: undefined, error: null, isLoading: false } as unknown }))
const fetchSuburbs = vi.hoisted(() => vi.fn())

vi.mock('../../lib/freight', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/freight')>()),
  useAddressBook: () => book.current,
  fetchSuburbs,
}))

const ACME: Destination = {
  source: 'address_book', broker1_location_id: 11, name: 'Acme Cleaning', street: '1 Mill Rd',
  suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175',
}
const FALLBACK = 'Not in the address book — enter a suburb'

beforeEach(() => {
  book.current = { data: ROWS, error: null, isLoading: false }
  fetchSuburbs.mockReset()
})

test('typing a name lists the match with its street and postcode', async () => {
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  const options = screen.getAllByRole('option')
  expect(options).toHaveLength(2)
  expect(options[0]).toHaveTextContent('Acme Cleaning')
  expect(options[0]).toHaveTextContent('1 Mill Rd')
  expect(options[0]).toHaveTextContent('3175')
  expect(options[1]).toHaveTextContent(FALLBACK)
})

test('the keyboard alone picks the first match on Enter and does not submit the form around it', async () => {
  const onChange = vi.fn()
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
  render(<form onSubmit={onSubmit}><DestinationPicker value={null} onChange={onChange} /></form>)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  await userEvent.keyboard('{Enter}')
  expect(onChange).toHaveBeenCalledWith(ACME)
  expect(onSubmit).not.toHaveBeenCalled()
})

test('Enter with nothing to pick does nothing, and still does not submit the form', async () => {
  const onChange = vi.fn()
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
  render(<form onSubmit={onSubmit}><DestinationPicker value={null} onChange={onChange} /></form>)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'zzz{Enter}')
  expect(onChange).not.toHaveBeenCalled()
  expect(onSubmit).not.toHaveBeenCalled()
})

test('ArrowDown moves through the rows and wraps back to the first', async () => {
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  const [first, last] = screen.getAllByRole('option')
  expect(first).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{ArrowDown}')
  expect(last).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{ArrowDown}')
  expect(first).toHaveAttribute('aria-selected', 'true')
})

test('at most eight address matches are listed, then the fallback', async () => {
  book.current = {
    data: Array.from({ length: 12 }, (_, i) => ({ ...ROWS[0], id: 100 + i, name: `Acme ${i}` })),
    error: null, isLoading: false,
  }
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  expect(screen.getAllByRole('option')).toHaveLength(9)
})

test('the fallback is always there, ArrowUp wraps to it, and Enter opens the suburb search', async () => {
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  expect(screen.getByRole('option', { name: FALLBACK })).toBeInTheDocument()

  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'a')
  expect(screen.getAllByRole('option').length).toBeGreaterThan(2)
  await userEvent.keyboard('{ArrowUp}')
  expect(screen.getByRole('option', { name: FALLBACK })).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('combobox', { name: 'Suburb or postcode' })).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Back to the address book' })).toBeInTheDocument()
})

test('Escape clears the text', async () => {
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  const box = screen.getByRole('combobox', { name: 'Deliver to' })
  await userEvent.type(box, 'acme')
  await userEvent.keyboard('{Escape}')
  expect(box).toHaveValue('')
})

describe('suburb search', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
  afterEach(() => { vi.useRealTimers() })

  const DANDENONG: Suburb = { suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' }

  async function openSuburbs(onChange = vi.fn()) {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<DestinationPicker value={null} onChange={onChange} />)
    await user.click(screen.getByRole('combobox', { name: 'Deliver to' }))
    await user.click(screen.getByRole('option', { name: FALLBACK }))
    return { user, onChange, box: screen.getByRole('combobox', { name: 'Suburb or postcode' }) }
  }

  test('three characters and a pause fetch once, and picking a result reports the suburb', async () => {
    fetchSuburbs.mockResolvedValue([DANDENONG])
    const { user, onChange, box } = await openSuburbs()
    await user.type(box, 'dan')
    expect(fetchSuburbs).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(fetchSuburbs).toHaveBeenCalledTimes(1)
    expect(fetchSuburbs).toHaveBeenCalledWith('dan')

    await user.click(await screen.findByRole('option', { name: /DANDENONG SOUTH/ }))
    expect(onChange).toHaveBeenCalledWith({ source: 'suburb', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' })
  })

  test('the first result is highlighted and Enter picks it; ids stay valid for screen readers', async () => {
    fetchSuburbs.mockResolvedValue([DANDENONG, DANDENONG])
    const { user, onChange, box } = await openSuburbs()
    await user.type(box, 'dan')
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(options[0].id).not.toMatch(/\s/)
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0].id)
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith({ source: 'suburb', suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' })
  })

  test('no-match is only said once a reply has come back empty', async () => {
    fetchSuburbs.mockResolvedValue([])
    const { user, box } = await openSuburbs()
    await user.type(box, 'zzz')
    expect(screen.queryByText('No suburbs match yet.')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(await screen.findByText('No suburbs match yet.')).toBeInTheDocument()
  })

  test('a failed search shows its message', async () => {
    fetchSuburbs.mockRejectedValue(new FreightError('UNREACHABLE', "Couldn't reach Freight broker 1. Try again."))
    const { user, box } = await openSuburbs()
    await user.type(box, 'dan')
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(await screen.findByText("Couldn't reach Freight broker 1. Try again.")).toBeInTheDocument()
  })

  test('a reply that lands after going back to the address book is dropped', async () => {
    let release: (s: Suburb[]) => void = () => {}
    fetchSuburbs.mockImplementationOnce(() => new Promise<Suburb[]>((r) => { release = r }))
    const { user, box } = await openSuburbs()
    await user.type(box, 'dan')
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    await user.click(screen.getByRole('button', { name: 'Back to the address book' }))
    await act(async () => { release([DANDENONG]) })
    await user.click(screen.getByRole('option', { name: FALLBACK }))
    expect(screen.queryByRole('option', { name: /DANDENONG/ })).toBeNull()
  })

  test('two characters never call it', async () => {
    const { user, box } = await openSuburbs()
    await user.type(box, 'da')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(fetchSuburbs).not.toHaveBeenCalled()
  })

  test('a slow reply that lands after a newer one does not replace it', async () => {
    let releaseSlow: (s: Suburb[]) => void = () => {}
    fetchSuburbs.mockImplementationOnce(() => new Promise<Suburb[]>((r) => { releaseSlow = r }))
    fetchSuburbs.mockResolvedValueOnce([{ suburb: 'DANDENONG SOUTH', state: 'VIC', postcode: '3175' }])
    const { user, box } = await openSuburbs()

    await user.type(box, 'dan')
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    await user.type(box, 'd')
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(await screen.findByRole('option', { name: /DANDENONG SOUTH/ })).toBeInTheDocument()

    await act(async () => { releaseSlow([{ suburb: 'DANBY', state: 'QLD', postcode: '4000' }]) })
    expect(screen.queryByRole('option', { name: /DANBY/ })).toBeNull()
    expect(screen.getByRole('option', { name: /DANDENONG SOUTH/ })).toBeInTheDocument()
  })

  test('Back to the address book returns to address mode', async () => {
    const { user } = await openSuburbs()
    await user.click(screen.getByRole('button', { name: 'Back to the address book' }))
    expect(screen.getByRole('combobox', { name: 'Deliver to' })).toBeInTheDocument()
  })
})

test('with a value it shows the address and Change clears it', async () => {
  const onChange = vi.fn()
  render(<DestinationPicker value={ACME} onChange={onChange} />)
  expect(screen.getByText('Acme Cleaning, 1 Mill Rd, DANDENONG SOUTH VIC 3175')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Change' }))
  expect(onChange).toHaveBeenCalledWith(null)
})

test('after a pick and Change the picker starts clean', async () => {
  function Harness() {
    const [v, setV] = useState<Destination | null>(null)
    return <DestinationPicker value={v} onChange={setV} />
  }
  render(<Harness />)
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme{Enter}')
  await userEvent.click(screen.getByRole('button', { name: 'Change' }))
  expect(screen.getByRole('combobox', { name: 'Deliver to' })).toHaveValue('')
})

test('a typed suburb shows without a name or street', () => {
  render(<DestinationPicker value={{ source: 'suburb', suburb: 'MANLY', state: 'NSW', postcode: '2095' }} onChange={vi.fn()} />)
  expect(screen.getByText('MANLY NSW 2095')).toBeInTheDocument()
})

test('Change puts the cursor back in the search', async () => {
  function Harness() {
    const [v, setV] = useState<Destination | null>(ACME)
    return <DestinationPicker value={v} onChange={setV} />
  }
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Change' }))
  expect(screen.getByRole('combobox', { name: 'Deliver to' })).toHaveFocus()
})

test('while the address book loads the input still works and says so', async () => {
  book.current = { data: undefined, error: null, isLoading: true }
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  expect(screen.getByText('Loading the address book…')).toBeInTheDocument()
  await userEvent.type(screen.getByRole('combobox', { name: 'Deliver to' }), 'acme')
  expect(screen.getByRole('option', { name: FALLBACK })).toBeInTheDocument()
})

test('an address book that failed says why and the fallback still leads to a suburb search', async () => {
  book.current = { data: undefined, error: new FreightError('UNREACHABLE', "Couldn't reach Freight broker 1. Try again."), isLoading: false }
  render(<DestinationPicker value={null} onChange={vi.fn()} />)
  expect(screen.getByText("Couldn't reach Freight broker 1. Try again.")).toBeInTheDocument()
  await userEvent.click(screen.getByRole('option', { name: FALLBACK }))
  expect(screen.getByRole('combobox', { name: 'Suburb or postcode' })).toBeInTheDocument()
})
