// Out for delivery (migration 0073): a Sent out pallet Order's shipment, kept
// after the Order itself is archived, until it is Delivered and three days
// beyond. The Freight page's Out for delivery tab lists them.

import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc } from './rpc'
import { useTableInvalidation } from './realtime'
import type { FreightCompany } from './booking'

export type Shipment = {
  /** The archived Order's id, which the Freight broker 1 sync's links use too. */
  source_id: string
  customer_name: string
  invoice_number: string | null
  freight_company: FreightCompany | null
  carrier: string | null
  /** The linked Freight broker 1 consignment's number, else the one it was sent out under. */
  consignment: string | null
  sent_at: string
  /** The linked consignment's first pickup scan, when the sync has one. */
  picked_up_at: string | null
  /** The linked consignment's latest carrier status and when it changed; null with no tracking. */
  status_name: string | null
  status_at: string | null
  delivered_at: string | null
  delivered_how: 'manual' | 'tracking' | null
}

/** Days out from this many Melbourne days is late. */
export const LATE_DAYS = 7

export function useOutForDelivery() {
  // Delivered, a new shipment, and the sync's pickup scans all change the list.
  useTableInvalidation('shipments-changes', ['order_shipments', 'freight_consignments', 'freight_consignment_links'], 'shipments')
  return useQuery({
    queryKey: ['shipments'],
    queryFn: async (): Promise<Shipment[]> => {
      const { data, error } = await supabase.rpc('out_for_delivery')
      if (error) throw error
      return (data ?? []) as Shipment[]
    },
  })
}

export function useMarkDelivered() {
  return useMutation({
    mutationFn: (v: { sourceId: string }) => rpc('mark_shipment_delivered', { p_source_id: v.sourceId }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['shipments'] }) },
  })
}

/** When it left: the carrier's pickup scan, else when it was Sent out. */
export const pickedUpAt = (s: Shipment) => s.picked_up_at ?? s.sent_at

const melbourneDay = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
const dayNumber = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Melbourne calendar days since it was picked up: 0 on the day it left. */
export function daysOut(s: Shipment, now: Date = new Date()): number {
  return dayNumber(melbourneDay(now)) - dayNumber(melbourneDay(new Date(pickedUpAt(s))))
}

/** "Tue 24 Nov", in Melbourne. */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short' })
    .replace(',', '')
}

/**
 * Does a shipment answer to what was typed in the Freight search box? As
 * matchesOrder, case-insensitive on the customer and invoice (a leading "#"
 * dropped), and the consignment number too.
 */
export function matchesShipment(s: Shipment, query: string): boolean {
  const q = query.trim().replace(/^#/, '').toLowerCase()
  if (!q) return true
  return [s.customer_name, s.invoice_number, s.consignment].some((v) => (v ?? '').toLowerCase().includes(q))
}

/** "Tue 24 Nov 3:51pm", in Melbourne: when the carrier's status last changed. */
export function timeLabel(iso: string): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s/g, '').toLowerCase()
  return `${dayLabel(iso)} ${time}`
}

/** What a card says, and the status filter offers, for a shipment with no linked Freight broker 1 consignment. */
export const NO_TRACKING = 'No tracking'

/**
 * Does a shipment pass the status filter on Out for delivery? Empty is every
 * shipment; NO_TRACKING those with no tracking (another Freight company, or
 * not matched to a consignment yet); anything else that latest carrier status.
 */
export function matchesStatus(s: Shipment, filter: string): boolean {
  if (!filter) return true
  return (s.status_name ?? NO_TRACKING) === filter
}

/** The carrier statuses on these shipments, each once, A to Z: the filter's choices. */
export function statusesOf(shipments: Shipment[]): string[] {
  return [...new Set(shipments.flatMap((s) => (s.status_name ? [s.status_name] : [])))].sort((a, b) => a.localeCompare(b))
}
