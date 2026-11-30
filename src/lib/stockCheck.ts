import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'
import { useTableInvalidation } from './realtime'
import type { ShelfRow } from './stockCheckList'

export type CheckItem = {
  product_id: string
  size_code: string
  /** The row's place on the shelf list when it was answered. */
  position: number
  result: 'correct' | 'incorrect'
  /** The app's number when the row was first answered. */
  qty_seen: number
  /** The last number typed, if the stock was changed. */
  qty_set: number | null
  manufactured: number
  checked_by_name: string | null
  checked_at: string
  product_name: string
}

export type StockCheck = {
  id: string
  started_by_name: string | null
  started_at: string
  finished_by_name: string | null
  finished_at: string | null
  /** Set at finish: the shelf rows that got no answer. */
  unchecked: { name: string; size: string }[] | null
  items: CheckItem[]
}

export type CheckResult = RpcResult & { check_id?: string }

// Two foreign keys run from a check to users, so each has to be named.
const SELECT = `id, started_at, finished_at, unchecked,
  started:users!stock_checks_started_by_fkey(name),
  finished:users!stock_checks_finished_by_fkey(name),
  stock_check_items(product_id, size_code, position, result, qty_seen, qty_set, manufactured, checked_at,
    products(name), users(name))`

type Named = { name: string } | null
type Raw = {
  id: string; started_at: string; finished_at: string | null; unchecked: StockCheck['unchecked']
  started: Named; finished: Named
  stock_check_items: (Omit<CheckItem, 'checked_by_name' | 'product_name'> & { products: Named; users: Named })[]
}

function shape(r: Raw): StockCheck {
  return {
    id: r.id, started_at: r.started_at, finished_at: r.finished_at, unchecked: r.unchecked,
    started_by_name: r.started?.name ?? null,
    finished_by_name: r.finished?.name ?? null,
    items: r.stock_check_items.map(({ products, users, ...i }) => ({
      ...i, product_name: products?.name ?? '—', checked_by_name: users?.name ?? null,
    })).sort((a, b) => a.position - b.position),
  }
}

const useLive = () =>
  useTableInvalidation('stock-check-changes', ['stock_checks', 'stock_check_items'], 'stock-checks')

/** The check in progress, if there is one. Looking never starts one. */
export function useOpenStockCheck() {
  useLive()
  return useQuery({
    queryKey: ['stock-checks', 'open'],
    queryFn: async (): Promise<StockCheck | null> => {
      const { data, error } = await supabase.from('stock_checks').select(SELECT).is('finished_at', null).maybeSingle()
      if (error) throw error
      return data ? shape(data as unknown as Raw) : null
    },
  })
}

export function usePastStockChecks() {
  useLive()
  return useQuery({
    queryKey: ['stock-checks', 'past'],
    queryFn: async (): Promise<StockCheck[]> => {
      const { data, error } = await supabase.from('stock_checks').select(SELECT)
        .not('finished_at', 'is', null).order('finished_at', { ascending: false })
      if (error) throw error
      return ((data ?? []) as unknown as Raw[]).map(shape)
    },
  })
}

/** What every answer names: the row, and the open check if the screen has one. */
type Target = { product_id: string; size_code: string; position: number; check_id: string | null }
const target = (v: Target) => ({
  p_product: v.product_id, p_size: v.size_code, p_position: v.position, p_check: v.check_id,
})
const refresh = (...keys: string[]) => () => {
  for (const k of ['stock-checks', ...keys]) queryClient.invalidateQueries({ queryKey: [k] })
}

export function useCheckCorrect() {
  return useMutation({
    mutationFn: (v: Target & { expected_qty: number }): Promise<CheckResult> =>
      rpc('stock_check_correct', { ...target(v), p_expected_qty: v.expected_qty }),
    // Stock too: a refusal means the number on screen is stale, and a retry
    // against the same stale number would be refused for ever.
    onSuccess: refresh('stock'),
  })
}

export function useCheckSetQuantity() {
  return useMutation({
    mutationFn: (v: Target & { new_qty: number; expected_qty: number }): Promise<CheckResult> =>
      rpc('stock_check_set_quantity', { ...target(v), p_new_qty: v.new_qty, p_expected_qty: v.expected_qty }),
    onSuccess: refresh('stock'),
  })
}

export function useCheckManufacture() {
  return useMutation({
    mutationFn: (v: Target & { qty: number }): Promise<CheckResult> =>
      rpc('stock_check_manufacture', { ...target(v), p_qty: v.qty }),
    onSuccess: refresh('stock', 'manufacturing'),
  })
}

export function useCheckUncheck() {
  return useMutation({
    mutationFn: (v: { check_id: string; product_id: string; size_code: string }) =>
      rpc('stock_check_uncheck', { p_check: v.check_id, p_product: v.product_id, p_size: v.size_code }),
    onSuccess: refresh(),
  })
}

export function useFinishCheck() {
  return useMutation({
    mutationFn: (v: { check_id: string; unchecked: { name: string; size: string }[] }) =>
      rpc('finish_stock_check', { p_check: v.check_id, p_unchecked: v.unchecked }),
    onSuccess: refresh(),
  })
}

export function useDiscardCheck() {
  return useMutation({
    mutationFn: (v: { check_id: string }) => rpc('discard_stock_check', { p_check: v.check_id }),
    onSuccess: refresh(),
  })
}

export function itemFor(c: StockCheck | null | undefined, row: ShelfRow): CheckItem | undefined {
  return c?.items.find((i) => i.product_id === row.stock.product_id && i.size_code === row.size)
}

/** The one-line account of a check. A row both changed and manufactured counts in each. */
export function summarise(c: StockCheck) {
  return {
    checked: c.items.length,
    changed: c.items.filter((i) => i.qty_set !== null).length,
    manufactured: c.items.filter((i) => i.manufactured > 0).length,
    correct: c.items.filter((i) => i.result === 'correct').length,
    unchecked: c.unchecked?.length ?? 0,
  }
}

/** "Mon 9 Nov" — the day in Melbourne, whatever zone the device thinks it is in. */
export function melbourneDay(at: string, withYear = false): string {
  // en-GB, not en-AU: this ICU build renders en-AU's `month: 'short'` as "July".
  return new Date(at).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'Australia/Melbourne',
  }).replace(',', '')
}
