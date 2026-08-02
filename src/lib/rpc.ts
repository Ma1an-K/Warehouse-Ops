import { supabase } from './supabase'

export type RpcResult = { ok: boolean; error_code?: string; detail?: string }

export async function rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as RpcResult
}
