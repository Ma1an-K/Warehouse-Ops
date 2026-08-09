-- Close every SECURITY DEFINER function to the public anon key.
--
-- WHAT WENT WRONG. Migrations since 0008 have locked sensitive functions with
--
--     revoke execute on function public.resolve_pin(text) from public;
--
-- and that is correct SQL. It is also not enough on a hosted Supabase project,
-- where the Data API roles hold EXECUTE **granted directly to `anon` and
-- `authenticated`**, not merely inherited from PUBLIC. Revoking from PUBLIC
-- does not touch a direct grant, so the revoke ran, reported success, and left
-- the function wide open.
--
-- Verified against the live project on 2026-08-01: an unauthenticated caller
-- holding the anon key — which ships in the bundle to every visitor by design —
-- could call
--
--     POST /rest/v1/rpc/resolve_pin  {"p_pin":"0904"}
--
-- and receive the matching user's id. That is a PIN oracle: all 10,000 four-digit
-- PINs testable at full speed, past the login function and past the rate limits
-- in 0032 and 0033, which only ever guarded the front door. `set_user_pin` was
-- exposed the same way and has no internal check at all, so it could set any
-- user's PIN — account takeover.
--
-- The local stack does not auto-expose, so the same SQL really does produce a
-- locked-down database there. Every "anon is denied" test passed against a
-- database configured unlike production. Behavioural tests cannot catch this;
-- the assertion at the foot of this migration can, and runs everywhere.
--
-- THE APPROACH. Not a list of names to patch — a default deny. Take EXECUTE away
-- from anon and authenticated on every function in `public`, then hand back
-- exactly the ones the app calls from the browser. Anything added later starts
-- closed, which is the right way round: a function that should be reachable
-- fails loudly in testing, whereas one that should not stays quietly exploitable.
do $$
declare v_fn record;
begin
  for v_fn in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       -- Functions belonging to an extension are not ours to re-permission.
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn.sig);
  end loop;
end $$;

-- service_role held EXECUTE only through the PUBLIC grant the loop just took
-- away, so without this the key the Edge Functions and import scripts use would
-- have quietly lost access to every RPC. Restoring it costs nothing: service_role
-- already bypasses RLS and holds full DML on every table. It is the key that must
-- never reach a browser, not one to fence in here.
grant execute on all functions in schema public to service_role;

-- The helpers every RLS policy is written in terms of. These are not called by
-- the browser — they are evaluated INSIDE the policies, as the querying role, so
-- without EXECUTE every policy raises "permission denied for function
-- is_app_user" and ordinary reads fail outright instead of returning no rows.
-- Granted to anon as well as authenticated for that reason: a signed-out caller
-- must be able to evaluate a policy to false, not error on it.
--
-- Safe to expose. Each takes no arguments and reports only on the caller's own
-- identity via auth.uid(), so none of them says anything about anybody else.
-- current_app_user() is deliberately NOT here: it returns the whole users row,
-- pin_hash included, and stays service_role only as 0007 intended.
grant execute on function public.is_app_user() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_owner() to anon, authenticated;
grant execute on function public.current_role() to anon, authenticated;

-- What the browser is allowed to call. Every one of these authorises the caller
-- itself — `is_app_user()`, `is_admin()`, `is_owner()` — so reaching it is not
-- the same as being permitted to use it. That belt-and-braces is why the admin
-- RPCs were never actually exploitable, only reachable.
grant execute on function public.create_order(text, text, boolean, jsonb, text) to authenticated;
grant execute on function public.edit_order(uuid, text, text, jsonb, text) to authenticated;
grant execute on function public.delete_order(uuid) to authenticated;
grant execute on function public.wrap_order(uuid) to authenticated;
grant execute on function public.wrap_order_plan(uuid) to authenticated;
grant execute on function public.unwrap_order(uuid) to authenticated;
grant execute on function public.send_order(uuid) to authenticated;
grant execute on function public.allocate_from_stock(uuid, uuid, text) to authenticated;
grant execute on function public.set_stock_quantity(uuid, text, int, int) to authenticated;
grant execute on function public.record_manufacture(uuid, text, int, uuid[]) to authenticated;
grant execute on function public.record_kh_manufacture(uuid, int) to authenticated;
grant execute on function public.change_my_pin(text, text) to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_set_pin(uuid, text) to authenticated;
grant execute on function public.admin_set_role(uuid, public.user_role) to authenticated;
grant execute on function public.admin_deactivate_user(uuid) to authenticated;
grant execute on function public.admin_reactivate_user(uuid) to authenticated;
grant execute on function public.admin_set_timesheet_visibility(uuid, boolean) to authenticated;

-- The login function and the importers reach the database as service_role, which
-- bypasses all of this. Restated rather than assumed, since the loop above took
-- everything away.
grant execute on function public.resolve_pin(text) to service_role;
grant execute on function public.set_user_pin(uuid, text) to service_role;
grant execute on function public.login_gate(text) to service_role;
grant execute on function public.login_failed(text) to service_role;
grant execute on function public.login_succeeded(text) to service_role;
grant execute on function public.current_app_user() to service_role;

-- Refuse to apply unless the hole is actually shut. A migration that reports
-- success while leaving a PIN oracle reachable is exactly how this got here.
do $$
declare v_open text[];
begin
  select array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text) into v_open
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('resolve_pin', 'set_user_pin', 'current_app_user',
                       'log_stock_movement', 'login_gate', 'login_failed', 'login_succeeded')
     and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'));

  if v_open is not null then
    raise exception 'still reachable by anon/authenticated: %', array_to_string(v_open, ', ');
  end if;
end $$;
