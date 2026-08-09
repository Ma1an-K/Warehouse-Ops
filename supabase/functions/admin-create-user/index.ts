import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

/**
 * Creates a person who can actually log in.
 *
 * The database RPC alone cannot do this: signing in needs a Supabase auth user,
 * and creating one needs the service role, which no browser may hold. So the
 * check that the caller is an admin happens here, against the caller's own
 * session, before the service role is used for anything.
 */
Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  try {
    // 1. Who is asking? Their access token, not the anon key.
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!token) return json({ error: 'FORBIDDEN' }, 401)

    const { data: caller, error: callerErr } = await admin.auth.getUser(token)
    if (callerErr || !caller.user) return json({ error: 'FORBIDDEN' }, 401)

    const { data: me } = await admin
      .from('users').select('role, active').eq('auth_user_id', caller.user.id).single()
    if (!me?.active || (me.role !== 'admin' && me.role !== 'owner')) return json({ error: 'FORBIDDEN' }, 403)

    // 2. What are they asking for?
    const { name, pin, role } = await req.json()
    if (typeof name !== 'string' || name.trim().length === 0) return json({ error: 'NAME_REQUIRED' }, 400)
    if (typeof pin !== 'string' || !/^\d{4,12}$/.test(pin)) return json({ error: 'BAD_PIN' }, 400)
    if (role !== 'employee' && role !== 'admin' && role !== 'owner') return json({ error: 'BAD_ROLE' }, 400)
    // An admin may appoint another admin; only an owner may appoint an owner.
    if (role === 'owner' && me.role !== 'owner') return json({ error: 'FORBIDDEN' }, 403)

    // 3. Refuse a PIN already in use, before creating anything. set_user_pin
    //    would also refuse, but only after an auth user existed.
    const { data: taken } = await admin.rpc('resolve_pin', { p_pin: pin })
    if (taken) return json({ error: 'PIN_TAKEN' }, 409)

    // 4. Auth user first — the app row is useless without one.
    const email = `u-${crypto.randomUUID()}@kestrel.local`
    const { data: created, error: authErr } = await admin.auth.admin.createUser({
      email, email_confirm: true,
    })
    if (authErr || !created.user) return json({ error: 'AUTH_FAILED' }, 500)

    const { data: row, error: insertErr } = await admin
      .from('users')
      .insert({ name: name.trim(), role, auth_user_id: created.user.id })
      .select('id').single()

    if (insertErr || !row) {
      // Leave nothing behind: an orphan auth user would be invisible in the app
      // and would still occupy its email.
      await admin.auth.admin.deleteUser(created.user.id)
      return json({ error: 'CREATE_FAILED' }, 500)
    }

    const { error: pinErr } = await admin.rpc('set_user_pin', { p_user: row.id, p_pin: pin })
    if (pinErr) {
      await admin.from('users').delete().eq('id', row.id)
      await admin.auth.admin.deleteUser(created.user.id)
      return json({ error: pinErr.message.includes('PIN_TAKEN') ? 'PIN_TAKEN' : 'CREATE_FAILED' }, 409)
    }

    return json({ ok: true, id: row.id })
  } catch {
    return json({ error: 'CREATE_FAILED' }, 500)
  }
})
