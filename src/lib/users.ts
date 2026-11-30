import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import { rpc, type RpcResult } from './rpc'

export type Role = 'employee' | 'admin' | 'owner'

export type ManagedUser = {
  id: string
  name: string
  role: Role
  active: boolean
  /** Null for anyone whose PIN predates the readable copy — reset it to see one. */
  pin: string | null
  /** A row with no auth user cannot sign in, whatever its PIN. */
  can_log_in: boolean
  /** Shown the in-app notice when someone else wraps an Order (0075). */
  wrapped_alerts: boolean
}

const invalidate = () => queryClient.invalidateQueries({ queryKey: ['managed-users'] })

export function useManagedUsers(enabled: boolean) {
  return useQuery({
    queryKey: ['managed-users'],
    enabled,
    queryFn: async (): Promise<ManagedUser[]> => {
      const { data, error } = await supabase.rpc('admin_list_users')
      if (error) throw error
      return (data ?? []) as ManagedUser[]
    },
  })
}

/**
 * Creating a person needs a Supabase auth user, which needs the service role —
 * so in production this goes through an Edge Function rather than an RPC — see
 * supabase/functions/admin-create-user. The demo has no auth service and no
 * Edge Functions, so it answers the same call from its own backend.
 */
export function useCreateUser() {
  return useMutation({
    mutationFn: (v: { name: string; pin: string; role: Role }) =>
      rpc('admin_create_user', v) as Promise<RpcResult>,
    onSuccess: invalidate,
  })
}

export function useSetUserRole() {
  return useMutation({
    mutationFn: (v: { id: string; role: Role }) =>
      rpc('admin_set_role', { p_user: v.id, p_role: v.role }),
    onSuccess: invalidate,
  })
}

export function useSetUserPin() {
  return useMutation({
    mutationFn: (v: { id: string; pin: string }) =>
      rpc('admin_set_pin', { p_user: v.id, p_pin: v.pin }) as Promise<RpcResult>,
    onSuccess: invalidate,
  })
}

export function useSetUserActive() {
  return useMutation({
    mutationFn: (v: { id: string; active: boolean }) =>
      rpc(v.active ? 'admin_reactivate_user' : 'admin_deactivate_user', { p_user: v.id }),
    onSuccess: invalidate,
  })
}

export function useSetWrappedAlerts() {
  return useMutation({
    mutationFn: (v: { id: string; on: boolean }) =>
      rpc('admin_set_wrapped_alerts', { p_user: v.id, p_on: v.on }),
    onSuccess: () => {
      invalidate()
      // An admin switching their own takes effect without a reload.
      queryClient.invalidateQueries({ queryKey: ['wrapped-alerts'] })
    },
  })
}
