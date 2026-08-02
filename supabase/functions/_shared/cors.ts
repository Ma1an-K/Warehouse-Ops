// CORS for credential-issuing endpoints. In production set ALLOWED_ORIGINS
// (comma-separated, e.g. "https://app.example.com,https://www.example.com"); the
// request Origin is reflected only when it is on the allowlist, otherwise the first
// allowed origin is returned (so unknown origins never get a usable wildcard grant).
//
// With ALLOWED_ORIGINS unset the endpoint falls back to development behaviour and
// allows loopback origins only. It used to decide that from SUPABASE_URL, but inside
// the local edge runtime that variable is the container's internal hostname
// (http://kong:8000), so a local stack judged itself remote and answered with no
// Access-Control-Allow-Origin at all. The browser then discarded a perfectly good
// 200 and the login screen hung with no error. The Origin header is the thing being
// judged, so judge that rather than inferring it.
//
// Allowing loopback when no allowlist is configured is not a production hole: an
// unset ALLOWED_ORIGINS is a misconfiguration to fix, and CORS never protected this
// endpoint from non-browser callers anyway — the PIN and its rate limiting do.
const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

export function corsHeaders(req: Request): Record<string, string> {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',').map((o) => o.trim()).filter(Boolean)
  const origin = req.headers.get('Origin') ?? ''

  let allowOrigin: string | null = null
  if (allowed.length > 0) {
    allowOrigin = allowed.includes(origin) ? origin : allowed[0]
  } else if (LOOPBACK.test(origin)) {
    allowOrigin = origin
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
  if (allowOrigin !== null) {
    headers['Access-Control-Allow-Origin'] = allowOrigin
  }
  return headers
}
