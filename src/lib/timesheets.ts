import { useMutation, useQuery } from '@tanstack/react-query'
import { queryClient } from './queryClient'
import { rpc } from './rpc'
import { supabase } from './supabase'

export type ShiftRow = {
  user_id: string; user_name: string; work_date: string
  time_in: string | null; time_out: string | null; total_hours: number | null
  notes: string | null
}

type RawShift = {
  user_id: string; work_date: string; time_in: string | null; time_out: string | null
  total_hours: string | number | null; notes: string | null; users: { name: string } | null
}

/**
 * Every user's shifts across an inclusive date range.
 *
 * NOTE the contrast with useMyShifts: `shifts_select_own` is `own OR is_admin()`,
 * so an admin reading WITHOUT a user_id filter legitimately gets everyone — which
 * is exactly what this needs, and exactly what the Shifts page must avoid.
 */
export function useShiftsInRange(from: string, to: string) {
  return useQuery({
    queryKey: ['shifts', 'range', from, to],
    queryFn: async (): Promise<ShiftRow[]> => {
      const { data, error } = await supabase
        .from('shifts')
        .select('user_id, work_date, time_in, time_out, total_hours, notes, users(name)')
        .gte('work_date', from).lte('work_date', to)
        .order('work_date')
      if (error) throw error
      return ((data ?? []) as unknown as RawShift[]).map((r) => ({
        user_id: r.user_id, user_name: r.users?.name ?? '(unknown)', work_date: r.work_date,
        time_in: r.time_in, time_out: r.time_out,
        total_hours: r.total_hours === null ? null : Number(r.total_hours),
        notes: r.notes,
      }))
    },
  })
}

export type MadeDayRecord = { made_on: string; product_id: string; size_code: string; quantity: number }

/** Kestrel Clean manufacturing across an inclusive date range, day retained. */
export function useManufacturedBetween(from: string, to: string) {
  return useQuery({
    queryKey: ['manufacturing', 'range', from, to],
    queryFn: async (): Promise<MadeDayRecord[]> => {
      const { data, error } = await supabase
        .from('manufacturing_records')
        .select('made_on, product_id, size_code, quantity')
        .eq('company', 'KC')
        .gte('made_on', from).lte('made_on', to)
        .order('made_on')
      if (error) throw error
      return ((data ?? []) as { made_on: string; product_id: string; size_code: string | null; quantity: number }[])
        .filter((r): r is MadeDayRecord => r.size_code !== null)
    },
  })
}

export type AppUser = { id: string; name: string; show_in_timesheets: boolean }

/** Active app users, for the timesheet employee filter. Admin-only in practice. */
export function useActiveUsers() {
  return useQuery({
    queryKey: ['users', 'active'],
    queryFn: async (): Promise<AppUser[]> => {
      const { data, error } = await supabase
        .from('users').select('id, name, show_in_timesheets').eq('active', true).order('name')
      if (error) throw error
      return (data ?? []) as AppUser[]
    },
  })
}

/** Admin-only: whether someone appears on the Timesheets page. Display only — the
 *  xlsx export still includes anyone who actually worked. */
export function useSetTimesheetVisibility() {
  return useMutation({
    mutationFn: (v: { userId: string; show: boolean }) =>
      rpc('admin_set_timesheet_visibility', { p_user: v.userId, p_show: v.show }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  })
}
