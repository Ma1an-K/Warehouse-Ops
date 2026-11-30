import { describeShipTo, matchAddressBook, parseShipTo, suggestDestination, type ShipTo } from './shipTo'
import type { AddressBookEntry } from './freight'

const ELLERY: ShipTo = { name: 'Ellery & Sons Pty Ltd', street: '12 Lantern St', suburb: 'Lantern', state: 'NSW', postcode: '2165' }
const entry = (over: Partial<AddressBookEntry> = {}): AddressBookEntry => ({
  id: 1, name: 'ELLERY & SONS PTY LTD', street: '12 Lantern Street', suburb: 'LANTERN', state: 'NSW', postcode: '2165', ...over,
})

test('parsing keeps the five parts, trimmed, with the state upper-cased', () => {
  expect(parseShipTo({ ...ELLERY, suburb: ' Lantern ', state: 'nsw', country: 'Australia' })).toEqual(ELLERY)
})

test('"None" is the scanner saying it could not read a part', () => {
  expect(parseShipTo({ name: 'None', street: 'none', suburb: 'Lantern', state: 'None', postcode: 'None' }))
    .toEqual({ name: '', street: '', suburb: 'Lantern', state: '', postcode: '' })
})

test.each([undefined, null, 'x', [], {}, { name: 'Only a name' }, { suburb: 'None', postcode: '' }, { suburb: 5 }])(
  'no address comes from %j', (raw) => { expect(parseShipTo(raw)).toBeNull() })

test('an address reads as one line, skipping blanks', () => {
  expect(describeShipTo(ELLERY)).toBe('Ellery & Sons Pty Ltd, 12 Lantern St, Lantern NSW 2165')
  expect(describeShipTo({ ...ELLERY, name: '', street: '' })).toBe('Lantern NSW 2165')
})

test('the same street in the same postcode matches, however it is written', () => {
  expect(matchAddressBook(ELLERY, [entry({ id: 5, name: 'Somebody Else' }), entry({ id: 6, postcode: '3000' })])?.id).toBe(5)
})

test('a different postcode never matches', () => {
  expect(matchAddressBook(ELLERY, [entry({ postcode: '2166' })])).toBeNull()
  expect(matchAddressBook({ ...ELLERY, postcode: '' }, [entry()])).toBeNull()
})

test('several entries at one address match only by name', () => {
  const book = [entry({ id: 1, name: 'Dock A Freight' }), entry({ id: 2, name: 'Ellery & Sons Pty Ltd' })]
  expect(matchAddressBook(ELLERY, book)?.id).toBe(2)
  expect(matchAddressBook({ ...ELLERY, name: 'Unknown Co' }, book)).toBeNull()
})

test('the name alone matches when one entry in the postcode carries it', () => {
  const moved = entry({ id: 3, street: '1 Other Rd' })
  expect(matchAddressBook(ELLERY, [moved])?.id).toBe(3)
  expect(matchAddressBook(ELLERY, [moved, entry({ id: 4, street: '2 Other Rd' })])).toBeNull()
})

test('a recognised address is suggested as its address-book entry', () => {
  expect(suggestDestination(ELLERY, [entry({ id: 9 })])).toEqual({
    inAddressBook: true,
    destination: {
      source: 'address_book', broker1_location_id: 9, name: 'ELLERY & SONS PTY LTD', street: '12 Lantern Street',
      suburb: 'LANTERN', state: 'NSW', postcode: '2165',
    },
  })
})

test('an unrecognised address falls back to its suburb', () => {
  expect(suggestDestination(ELLERY, [])).toEqual({
    inAddressBook: false, destination: { source: 'suburb', suburb: 'LANTERN', state: 'NSW', postcode: '2165' },
  })
})

test('nothing is suggested without a full suburb, state and postcode', () => {
  expect(suggestDestination(null, [entry()])).toBeNull()
  expect(suggestDestination({ ...ELLERY, state: '' }, [])).toBeNull()
  expect(suggestDestination({ ...ELLERY, suburb: '' }, [])).toBeNull()
})
