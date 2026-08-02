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
 * so this goes through an Edge Function rather than an RPC. See
 * supabase/functions/admin-create-user.
 */
export function useCreateUser() {
  return useMutation({
    mutationFn: async (v: { name: string; pin: string; role: Role }) => {
      const { data: session } = await supabase.auth.getSession()
      const token = session.session?.access_token
      if (!token) return { ok: false, error_code: 'FORBIDDEN' } as RpcResult

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-create-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(v),
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok && body.ok) return { ok: true } as RpcResult
      return { ok: false, error_code: body.error ?? 'CREATE_FAILED' } as RpcResult
    },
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
