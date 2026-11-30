import type { AppUser } from './useAuth'

export type PinSession =
  /** `retryAfter` is seconds, and is set only when the attempt was rate limited. */
  | { ok: false; retryAfter?: number }
  | { ok: true; session: { access_token: string; refresh_token: string }; user: AppUser }

/**
 * Trades a PIN for a session through the `login` function, and signs nothing in.
 *
 * The app signs the result in on its own client; the Claude consent page signs it
 * in on a separate, in-memory one. Keeping the request apart from either is what
 * lets the two share it.
 */
export async function requestPinSession(pin: string): Promise<PinSession> {
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
    body: JSON.stringify({ pin }),
  })
  // Too many wrong PINs from this building is not a wrong PIN, and the pad
  // has to say something different or people will keep retyping a PIN they
  // know is correct.
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}))
    return { ok: false, retryAfter: Number(body?.retry_after) || 0 }
  }
  if (res.status !== 200) return { ok: false }
  const body = await res.json()
  return {
    ok: true,
    session: { access_token: body.access_token, refresh_token: body.refresh_token },
    user: body.user,
  }
}
