// What the order screens say when someone answers the Freight broker 1 sync: the
// database's refusals in plain words, how an order is named, and the question
// asked before a confirm sends an order out. Shared by the marks on order
// cards (ConsignmentMark) and the not-matched list (FreightSyncPanel).

import { pickedUpAt, type Consignment } from '../lib/freightSync'
import type { Order, OrderStatus } from '../lib/orders'
import type { RpcResult } from '../lib/rpc'

export type NamedOrder = Pick<Order, 'id' | 'customer_name' | 'invoice_number' | 'status' | 'weight_kg'>

export const SIGNED_OUT = "You're not signed in. Please log in again."
export const GONE = 'That order or consignment no longer exists.'
export const FAILED = 'Something went wrong — try again.'
export const CONFIRM_MESSAGES: Record<string, string> = {
  BAD_STATE: "Couldn't link it. The order must be wrapped or booked, and the consignment not already matched.",
  CANCELLED: 'That consignment was cancelled in Freight broker 1.',
  NOT_FOUND: GONE,
  FORBIDDEN: SIGNED_OUT,
}

/** "Lantern Bay Motel #7731", or a short id for an order this page has not loaded. */
export function nameOf(id: string, orders: NamedOrder[]): string {
  const o = orders.find((x) => x.id === id)
  if (!o) return `Order ${id.slice(0, 8)}`
  return o.invoice_number ? `${o.customer_name} #${o.invoice_number}` : o.customer_name
}

// The order card's status badge, in words.
const STATUS_TEXT: Record<OrderStatus, string> = { in_progress: 'In progress', wrapped: 'Wrapped', booked: 'Booked', completed: 'Sent out' }

/**
 * The names of the orders a person picks between, by id. Each is nameOf, and
 * where two of them would read the same ("Tanner Group" with no invoice number
 * yet), each of those adds its status and goods weight as its order card
 * shows them: "Tanner Group · Wrapped · 152 kg".
 */
export function pickNames(ids: string[], orders: NamedOrder[]): Map<string, string> {
  const unique = [...new Set(ids)]
  const plain = new Map(unique.map((id) => [id, nameOf(id, orders)]))
  const uses = new Map<string, number>()
  for (const name of plain.values()) uses.set(name, (uses.get(name) ?? 0) + 1)
  return new Map(unique.map((id) => {
    const name = plain.get(id)!
    const o = orders.find((x) => x.id === id)
    return [id, o && uses.get(name)! > 1 ? `${name} · ${STATUS_TEXT[o.status]} · ${o.weight_kg} kg` : name]
  }))
}

/** Sends one answer; the message to show when it was refused or failed, or null when it saved. */
export async function answerWith(send: () => Promise<RpcResult>, messages: Record<string, string>): Promise<string | null> {
  let r: RpcResult
  try { r = await send() } catch { return FAILED }
  return r.ok ? null : messages[r.error_code ?? ''] ?? FAILED
}

/**
 * Asked before a confirm that sends orders out (Freight broker 1 shows the goods
 * picked up): a wrapped order goes straight through Booked to Sent out, a
 * booked one is sent out, and neither can be undone.
 */
export function sendOutQuestion(c: Pick<Consignment, 'number' | 'left_at'>, names: string[]): string {
  const left = pickedUpAt(c)
  return `Freight broker 1 shows ${c.number} picked up${left ? ` ${left}` : ''}, so this sends out ${names.join(' and ')}. `
    + `This completes ${names.length > 1 ? 'both orders' : 'the order'} and can't be undone.`
}
