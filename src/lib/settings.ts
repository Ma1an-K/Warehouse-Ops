import { useMutation } from '@tanstack/react-query'
import { rpc } from './rpc'

/**
 * Changes the signed-in user's own PIN. The RPC takes no user id — it resolves the
 * caller — so this can never target anyone else.
 */
export function useChangeMyPin() {
  return useMutation({
    mutationFn: (v: { current: string; next: string }) =>
      rpc('change_my_pin', { p_current: v.current, p_new: v.next }),
  })
}
