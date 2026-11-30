// In production this keeps two phones on the warehouse floor in step: each
// screen subscribes to the tables it shows and refetches when another device
// changes them. The code is kept exactly as production runs it. In the demo the
// client's channels simply never fire — every visitor has a world of their own,
// so there is no second device to hear from, and React Query already refetches
// after each of this visitor's own changes.

import { useEffect, useRef } from 'react'
import type { RealtimeChannel, RealtimePostgresUpdatePayload } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { queryClient } from './queryClient'

type Entry = { channel: RealtimeChannel; count: number }

/** One live channel per topic, keyed by the logical topic name. */
const live = new Map<string, Entry>()

/**
 * A unique suffix per created channel. `removeChannel` resolves asynchronously,
 * so a topic can still be registered in the client for a moment after we drop
 * it — reusing the bare name would hand us back the dying channel.
 */
let seq = 0

/**
 * Watches tables and invalidates a query when they change.
 *
 * supabase-js keys channels by topic: a second caller of `.channel('stock')`
 * gets the SAME channel back, and adding a `postgres_changes` listener to a
 * channel that has already subscribed throws. Two screens watching one table is
 * ordinary here — Orders stays mounted while the edit form opens over it — so
 * subscribers share a single channel and the last one out removes it.
 */
export function useTableInvalidation(topic: string, tables: string[], queryKey: string): void {
  const key = tables.join(',')
  useEffect(() => {
    let entry = live.get(topic)
    if (!entry) {
      let channel = supabase.channel(`${topic}-${++seq}`)
      for (const table of key.split(',')) {
        channel = channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table },
          () => queryClient.invalidateQueries({ queryKey: [queryKey] }),
        )
      }
      entry = { channel: channel.subscribe(), count: 0 }
      live.set(topic, entry)
    }
    entry.count += 1

    return () => {
      const e = live.get(topic)
      if (!e) return
      e.count -= 1
      if (e.count > 0) return
      live.delete(topic)
      void supabase.removeChannel(e.channel)
    }
  }, [topic, key, queryKey])
}

/**
 * Hands each changed row of one table to `onUpdate`, for a caller that needs
 * the row itself rather than a refetch. Its own channel, not a shared one: it
 * has a single caller (the Wrapped alert in the Shell), and the shared channels
 * above only invalidate. The newest `onUpdate` is used without resubscribing.
 */
export function useTableUpdates<Row extends Record<string, unknown>>(topic: string, table: string, onUpdate: (row: Row) => void): void {
  const handler = useRef(onUpdate)
  useEffect(() => { handler.current = onUpdate })
  useEffect(() => {
    const channel = supabase.channel(`${topic}-${++seq}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table },
        (payload: RealtimePostgresUpdatePayload<Row>) => handler.current(payload.new))
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [topic, table])
}

/** Test seam: the registry is module state and outlives a single test. */
export function __resetRealtime(): void {
  live.clear()
}
