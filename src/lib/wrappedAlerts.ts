import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { useOrdersRealtime, type OrderStatus } from './orders'

/** When each Wrapped or Booked Order was wrapped. */
export type WrapTime = { id: string; status: OrderStatus; wrapped_at: string | null }

/** An orders row as realtime delivers it: every column, these are the ones the alert reads. */
export type OrderRow = WrapTime & { customer_name: string; invoice_number: string | null; wrapped_by: string | null }

/**
 * Every Wrapped and Booked Order with its wrap time, kept live. The Freight
 * menu item counts the Wrapped ones; the Wrapped alert starts from it, so an
 * Order already wrapped before the app opened is never announced.
 */
export function useWrapTimes() {
  useOrdersRealtime()
  return useQuery({
    queryKey: ['orders', 'wrap-times'],
    queryFn: async (): Promise<WrapTime[]> => {
      const { data, error } = await supabase.from('orders').select('id, status, wrapped_at').in('status', ['wrapped', 'booked'])
      if (error) throw error
      return (data ?? []) as WrapTime[]
    },
  })
}

/** Wrapped Orders waiting for freight: wrapped, not yet Booked. */
export function useWrappedCount(): number {
  return (useWrapTimes().data ?? []).filter((o) => o.status === 'wrapped').length
}

/** The signed-in person's Wrapped alerts switch (0075). Off until it says otherwise. */
export function useMyWrappedAlerts(userId: string | undefined): boolean {
  const { data } = useQuery({
    queryKey: ['wrapped-alerts', userId],
    enabled: !!userId,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from('users').select('wrapped_alerts').eq('id', userId!).single()
      if (error) throw error
      return (data as { wrapped_alerts: boolean }).wrapped_alerts === true
    },
  })
  return data === true
}

/**
 * A wrap time as milliseconds, so the API's and realtime's spellings of one
 * moment compare equal. Postgres keeps microseconds and may write the offset
 * as +00 or a space before the time, which not every browser's Date.parse
 * takes, so it is put into the one form they all do first. Unreadable is
 * null: better no alert than one on every change.
 */
export function wrapMoment(at: string | null): number | null {
  if (!at) return null
  const m = at.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d(?::?\d\d)?)?$/)
  if (!m) return null
  const ms = (m[3] ?? '').padEnd(3, '0').slice(0, 3)
  const zone = (m[4] ?? 'Z').replace(/^([+-]\d\d)$/, '$1:00').replace(/^([+-]\d\d)(\d\d)$/, '$1:$2')
  const t = Date.parse(`${m[1]}T${m[2]}.${ms}${zone}`)
  return Number.isNaN(t) ? null : t
}
