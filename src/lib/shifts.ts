import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { useAuth } from '../auth/useAuth'

export type Shift = {
  work_date: string
  time_in: string | null
  time_out: string | null
  total_hours: number | null
  notes: string | null
}

type RawShift = { work_date: string; time_in: string | null; time_out: string | null; total_hours: string | number | null; notes: string | null }

/** The signed-in worker's shifts across an inclusive YYYY-MM-DD range. */
export function useMyShifts(from: string, to: string) {
  const { user } = useAuth()
  const uid = user?.id ?? ''
  return useQuery({
    queryKey: ['shifts', uid, from, to],
    enabled: Boolean(uid),
    queryFn: async (): Promise<Shift[]> => {
      const { data, error } = await supabase
        .from('shifts')
        .select('work_date, time_in, time_out, total_hours, notes')
        // MUST filter explicitly: the RLS select policy is own-OR-admin, so an
        // admin would otherwise read every worker's rows into their own summary.
        .eq('user_id', uid)
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date')
      if (error) throw error
      return ((data ?? []) as RawShift[]).map((r) => ({
        work_date: r.work_date, time_in: r.time_in, time_out: r.time_out,
        total_hours: r.total_hours === null ? null : Number(r.total_hours),
        notes: r.notes,
      }))
    },
  })
}

export function useLogShift() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (v: { work_date: string; time_in: string; time_out: string; notes: string | null }) => {
      const { error } = await supabase
        .from('shifts')
        .upsert({ user_id: user?.id ?? '', ...v }, { onConflict: 'user_id,work_date' })
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shifts'] }),
  })
}
