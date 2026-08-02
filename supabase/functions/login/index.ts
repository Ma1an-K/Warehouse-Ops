import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { clientIp } from '../_shared/clientIp.ts'

Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (b: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(b), {
      status, headers: { ...cors, 'Content-Type': 'application/json', ...extra },
    })

  const ip = clientIp(req.headers)
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  // A wrong PIN from here, recorded before the reply so a caller that hangs up
  // early still spends its budget.
  const wrongPin = async () => {
    await admin.rpc('login_failed', { p_ip: ip })
    return json({ error: 'INVALID_PIN' }, 401)
  }

  try {
    const { data: allowance } = await admin.rpc('login_gate', { p_ip: ip })
    const gate = allowance as { allowed: boolean; retry_after: number } | null
    if (gate && !gate.allowed) {
      return json({ error: 'TOO_MANY_ATTEMPTS', retry_after: gate.retry_after }, 429,
        { 'Retry-After': String(gate.retry_after) })
    }

    const { pin } = await req.json()
    // Validate shape: digits only, 4–12 chars. Rejects junk before any DB work.
    // Malformed input is not a guess at somebody's PIN, so it is not counted.
    if (typeof pin !== 'string' || !/^\d{4,12}$/.test(pin)) return json({ error: 'INVALID_PIN' }, 401)

    // 1. PIN → app user
    const { data: userId } = await admin.rpc('resolve_pin', { p_pin: pin })
    if (!userId) return await wrongPin()

    const { data: u } = await admin
      .from('users').select('id, name, role, auth_user_id').eq('id', userId).single()
    if (!u?.auth_user_id) return await wrongPin()

    // 2. app user → auth email (no stored password)
    const { data: authUser, error: getErr } = await admin.auth.admin.getUserById(u.auth_user_id)
    if (getErr || !authUser.user?.email) return await wrongPin()

    // 3. mint a session passwordlessly: generateLink → verifyOtp
    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink', email: authUser.user.email,
    })
    if (linkErr || !link?.properties?.hashed_token) return await wrongPin()

    const signer = createClient(
      Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
      { auth: { persistSession: false } },
    )
    const { data: sess, error } = await signer.auth.verifyOtp({
      token_hash: link.properties.hashed_token, type: 'email',
    })
    if (error || !sess.session) return await wrongPin()

    // Somebody got in, so this address is the floor and not a script.
    await admin.rpc('login_succeeded', { p_ip: ip })

    return json({
      access_token: sess.session.access_token,
      refresh_token: sess.session.refresh_token,
      user: { id: u.id, name: u.name, role: u.role },
    })
  } catch {
    return json({ error: 'INVALID_PIN' }, 401)
  }
})
