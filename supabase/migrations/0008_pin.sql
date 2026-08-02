create function public.set_user_pin(p_user uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (
    select 1 from public.users
    where active and id <> p_user and pin_hash = crypt(p_pin, pin_hash)
  ) then
    raise exception 'PIN_TAKEN';
  end if;
  update public.users set pin_hash = crypt(p_pin, gen_salt('bf')) where id = p_user;
end;
$$;

create function public.resolve_pin(p_pin text) returns uuid
language sql security definer set search_path = public, extensions as $$
  select id from public.users
  where active and pin_hash is not null and pin_hash = crypt(p_pin, pin_hash)
  limit 1;
$$;

-- SECURITY: both are mutating/sensitive SECURITY DEFINER functions and Postgres
-- grants EXECUTE to PUBLIC by default. set_user_pin takes a target user id, so if it
-- stayed callable by `authenticated` ANY employee could set another user's PIN and log
-- in as them (account takeover). Lock BOTH to service_role only; admin flows call
-- set_user_pin via the SECURITY DEFINER admin RPCs (which run as owner). Self-service
-- "change my own PIN" is a separate, self-scoped RPC added in the Settings section.
revoke execute on function public.resolve_pin(text) from public;
revoke execute on function public.set_user_pin(uuid, text) from public;
grant execute on function public.resolve_pin(text) to service_role;
grant execute on function public.set_user_pin(uuid, text) to service_role;
