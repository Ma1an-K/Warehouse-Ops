// The Ship To address read off the invoice by the scanner.
//
// It is kept exactly as read, with nothing carrier-specific in it. Each carrier
// then recognises it in its own way when freight is quoted: Freight broker 1 by its
// Freight broker 1 address book (below); Freight broker 2 will get its own check beside it.

import type { AddressBookEntry, Destination } from './freight'

export type ShipTo = { name: string; street: string; suburb: string; state: string; postcode: string }

export const EMPTY_SHIP_TO: ShipTo = { name: '', street: '', suburb: '', state: '', postcode: '' }

// The scanner writes "None" for a part it could not read.
const part = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : ''
  return /^none$/i.test(s) ? '' : s
}

/** Null unless there is a suburb or a postcode: nothing else could be priced. */
export function parseShipTo(raw: unknown): ShipTo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const out: ShipTo = {
    name: part(r.name), street: part(r.street), suburb: part(r.suburb),
    state: part(r.state).toUpperCase(), postcode: part(r.postcode),
  }
  return out.suburb === '' && out.postcode === '' ? null : out
}

export function describeShipTo(s: ShipTo): string {
  return [s.name, s.street, [s.suburb, s.state, s.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

// "12 Lantern Street" and "40-46 LANTERN ST." are the same place.
const WORDS: Record<string, string> = {
  street: 'st', road: 'rd', avenue: 'ave', av: 'ave', drive: 'dr', court: 'ct', place: 'pl', highway: 'hwy',
  parade: 'pde', crescent: 'cres', boulevard: 'blvd', lane: 'ln', terrace: 'tce', close: 'cl', and: '',
  // Company endings say nothing about who it is.
  pty: '', pt: '', ltd: '', limited: '',
}
const tidy = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/p\/l/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').split(' ').map((w) => WORDS[w] ?? w).filter(Boolean).join(' ')

/**
 * The address-book entry this address plainly is, or null. A wrong match would
 * quietly send a pallet to the wrong door, so anything unclear is no match: the
 * postcode must agree, and then the street, or failing that the name alone when
 * exactly one entry in that postcode carries it.
 */
export function matchAddressBook(shipTo: ShipTo, book: AddressBookEntry[]): AddressBookEntry | null {
  const postcode = shipTo.postcode.trim()
  if (postcode === '') return null
  const near = book.filter((e) => e.postcode.trim() === postcode)
  const street = tidy(shipTo.street)
  const name = tidy(shipTo.name)
  const named = (rows: AddressBookEntry[]) => (name === '' ? [] : rows.filter((e) => tidy(e.name) === name))

  const onStreet = street === '' ? [] : near.filter((e) => tidy(e.street) === street)
  if (onStreet.length === 1) return onStreet[0]
  // Several entries at one address: only the one with this name, if there is one.
  if (onStreet.length > 1) return named(onStreet)[0] ?? null
  const byName = named(near)
  return byName.length === 1 ? byName[0] : null
}

export type ShipToSuggestion = { destination: Destination; inAddressBook: boolean }

/**
 * What the freight panel starts with for Freight broker 1: the address-book entry when
 * the address is recognised, otherwise its suburb, which is all a price needs.
 * Null when there is not enough of an address to price at all.
 */
export function suggestDestination(shipTo: ShipTo | null, book: AddressBookEntry[]): ShipToSuggestion | null {
  if (!shipTo) return null
  const e = matchAddressBook(shipTo, book)
  if (e) {
    return {
      inAddressBook: true,
      destination: {
        source: 'address_book', broker1_location_id: e.id, name: e.name, street: e.street,
        suburb: e.suburb, state: e.state, postcode: e.postcode,
      },
    }
  }
  if (shipTo.suburb === '' || shipTo.state === '' || shipTo.postcode === '') return null
  return {
    inAddressBook: false,
    destination: { source: 'suburb', suburb: shipTo.suburb.toUpperCase(), state: shipTo.state, postcode: shipTo.postcode },
  }
}
