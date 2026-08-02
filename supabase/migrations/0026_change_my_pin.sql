-- Self-service PIN change, as migration 0008 anticipated.
--
-- It deliberately takes NO user id: set_user_pin(p_user, p_pin) is locked to
-- service_role precisely because a parameterised version callable by `authenticated`
-- would let any employee set someone else's PIN and log in as them. This resolves the
-- caller from auth.uid() and can only ever change their own.
--
-- The current PIN is required even though the caller is authenticated: these are
-- shared warehouse devices, and a session left unlocked would otherwise let someone
-- change the owner's PIN and lock them out.
--
-- PIN uniqueness is a SECURITY requirement, not tidiness — resolve_pin identifies a
-- user by PIN alone, so two people sharing one would let either log in as the other.
create function public.change_my_pin(p_current text, p_new text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_actor uuid;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  if p_new is null or p_new !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error_code', 'BAD_PIN');
  end if;

  if not exists (
    select 1 from public.users
    where id = v_actor and pin_hash is not null and pin_hash = crypt(coalesce(p_current, ''), pin_hash)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'WRONG_PIN');
  end if;

  if exists (
    select 1 from public.users
    where active and id <> v_actor and pin_hash is not null and pin_hash = crypt(p_new, pin_hash)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'PIN_TAKEN');
  end if;

  update public.users set pin_hash = crypt(p_new, gen_salt('bf')) where id = v_actor;
  return jsonb_build_object('ok', true);
end; $$;

revoke execute on function public.change_my_pin(text, text) from public;
grant execute on function public.change_my_pin(text, text) to authenticated;
