// Proxy in front of the n8n scanner webhook.
//
// The webhook takes no authentication, and its address shipped in the client
// bundle as VITE_SCAN_WEBHOOK_URL — so anyone who opened dev tools on the app
// could point images at it and spend the account's vision-model credits. The
// address now lives here as SCAN_WEBHOOK_URL, a server-side secret, and getting
// through requires a session belonging to an active user of this app.
//
// The n8n workflow is not modified. This forwards the same multipart body it
// always received and hands the reply back untouched, including its status and
// its content type — the Respond node replies with TEXT containing JSON, and it
// is the client that reads the body raw and parses it.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (b: unknown, status: number) =>
    new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  const webhook = Deno.env.get('SCAN_WEBHOOK_URL')
  // Distinguished from a failed scan: this one is a configuration job, and the
  // app says so rather than telling a worker to try the photo again.
  if (!webhook) return json({ error: 'NOT_CONFIGURED' }, 503)

  // The caller's own token, not the anon key — this has to be a person.
  const auth = req.headers.get('Authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return json({ error: 'UNAUTHORIZED' }, 401)

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  const { data: caller, error: authErr } = await admin.auth.getUser(token)
  if (authErr || !caller.user) return json({ error: 'UNAUTHORIZED' }, 401)

  // A valid Supabase token is not enough: it must belong to somebody who still
  // works here. A deactivated account keeps its token until it expires.
  const { data: appUser } = await admin
    .from('users').select('id').eq('auth_user_id', caller.user.id).eq('active', true).maybeSingle()
  if (!appUser) return json({ error: 'UNAUTHORIZED' }, 401)

  let upstream: Response
  try {
    // Rebuild the form rather than streaming the raw body: reading it as
    // FormData and posting it again lets fetch generate a fresh boundary that
    // matches what we send, which forwarding the original Content-Type header
    // would not.
    const form = await req.formData()
    upstream = await fetch(webhook, { method: 'POST', body: form })
  } catch {
    return json({ error: 'UPSTREAM_UNREACHABLE' }, 502)
  }

  // Handed back as text with the upstream's status. The client reads the body
  // raw and parses it itself, because the Respond node's content type does not
  // reliably say what the body is.
  const body = await upstream.text()
  return new Response(body, {
    status: upstream.status,
    headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') ?? 'text/plain' },
  })
})
