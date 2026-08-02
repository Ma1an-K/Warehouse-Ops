/**
 * Who is calling, for rate-limiting purposes.
 *
 * This is security-sensitive and easy to get wrong. The obvious reading —
 * the first entry of x-forwarded-for — is the one an attacker controls, because
 * that header is just a request header: a caller can send
 * `x-forwarded-for: <anything>` and the trusted proxies APPEND their view to
 * the right of it. Keying a limiter off the leftmost entry means a fresh bucket
 * on every request and no limit at all.
 *
 * So, in order of trust:
 *
 *   1. cf-connecting-ip. Cloudflare fronts every Supabase Edge Function and
 *      refuses outright (403, error code 1000) any request that tries to supply
 *      this header itself, so its value is the platform's and not the caller's.
 *   2. The RIGHTMOST x-forwarded-for entry — the one written by the hop closest
 *      to us. Anything the caller invented has been pushed to the left of it.
 *
 * With neither present the caller shares one bucket rather than escaping the
 * limit; see _login_key in migration 0032.
 */
export function clientIp(headers: Headers): string {
  const cf = headers.get('cf-connecting-ip')?.trim()
  if (cf) return cf

  const hops = (headers.get('x-forwarded-for') ?? '')
    .split(',').map((h) => h.trim()).filter(Boolean)
  return hops.length > 0 ? hops[hops.length - 1] : ''
}
