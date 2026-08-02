-- Users section: create people, see their PINs, change their roles.
--
-- PIN VISIBILITY. Until now a PIN was bcrypt only and unreadable by anyone.
-- Admins need to read them back, which requires keeping a recoverable copy.
-- The trade-off was taken deliberately: a 4-digit PIN is 10,000 combinations,
-- so the hash was never much protection, and an admin who can reset a PIN
-- already has full impersonation. The recoverable copy is NOT granted to
-- `authenticated` — it leaves the database only through admin_list_users(),
-- which checks the caller's role. The hash remains the thing logins verify
-- against, so nothing about authentication changes.
alter table public.users add column if not exists pin_plain text;

-- Deliberately not granted: column privileges are per-column here, so a new
-- column is invisible to `authenticated` unless named. Stated anyway, because
-- the whole design rests on it.
revoke select (pin_plain) on public.users from authenticated;

-- ---------------------------------------------------------------- PIN writes
-- Both PIN setters now keep the recoverable copy in step with the hash.
create or replace function public.set_user_pin(p_user uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (
    select 1 from public.users
    where active and id <> p_user and pin_hash = crypt(p_pin, pin_hash)
  ) then
    raise exception 'PIN_TAKEN';
  end if;
  update public.users
     set pin_hash = crypt(p_pin, gen_salt('bf')),
         pin_plain = p_pin
   where id = p_user;
end;
$$;

create or replace function public.change_my_pin(p_current text, p_new text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  select id into v_id from public.users where auth_user_id = auth.uid() and active;
  if v_id is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  if not exists (select 1 from public.users where id = v_id and pin_hash = crypt(p_current, pin_hash)) then
    return jsonb_build_object('ok', false, 'error_code', 'WRONG_PIN');
  end if;
  if p_new is null or p_new !~ '^[0-9]{4,12}$' then
    return jsonb_build_object('ok', false, 'error_code', 'BAD_PIN');
  end if;
  if exists (
    select 1 from public.users where active and id <> v_id and pin_hash = crypt(p_new, pin_hash)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'PIN_TAKEN');
  end if;

  update public.users set pin_hash = crypt(p_new, gen_salt('bf')), pin_plain = p_new where id = v_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- role rules
-- An admin may appoint another admin; only an owner may appoint an owner, and
-- only an owner may act on someone who is already an admin or owner.
create or replace function public.admin_set_role(p_user uuid, p_role public.user_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if (select role from public.users where id = p_user) in ('admin','owner') and not public.is_owner() then
    raise exception 'FORBIDDEN';
  end if;
  if p_role = 'owner' and not public.is_owner() then raise exception 'FORBIDDEN'; end if;
  -- An owner cannot be left without a peer: the last one may not step down.
  if (select role from public.users where id = p_user) = 'owner' and p_role <> 'owner'
     and (select count(*) from public.users where role = 'owner' and active) <= 1 then
    raise exception 'LAST_OWNER';
  end if;
  update public.users set role = p_role where id = p_user;
end;
$$;

create or replace function public.admin_deactivate_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if (select role from public.users where id = p_user) in ('admin','owner') and not public.is_owner() then
    raise exception 'FORBIDDEN';
  end if;
  if (select role from public.users where id = p_user) = 'owner'
     and (select count(*) from public.users where role = 'owner' and active) <= 1 then
    raise exception 'LAST_OWNER';
  end if;
  update public.users set active = false where id = p_user;
end;
$$;

create or replace function public.admin_reactivate_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.users set active = true where id = p_user;
end;
$$;
revoke execute on function public.admin_reactivate_user(uuid) from public;
grant execute on function public.admin_reactivate_user(uuid) to authenticated;

-- ------------------------------------------------------------ admin PIN edit
-- Mirrors the role rules: an admin cannot change an admin's or owner's PIN,
-- because that would be a way to take their account.
create or replace function public.admin_set_pin(p_user uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  if (select role from public.users where id = p_user) in ('admin','owner') and not public.is_owner() then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,12}$' then
    return jsonb_build_object('ok', false, 'error_code', 'BAD_PIN');
  end if;
  if exists (
    select 1 from public.users where active and id <> p_user and pin_hash = crypt(p_pin, pin_hash)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'PIN_TAKEN');
  end if;
  perform public.set_user_pin(p_user, p_pin);
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.admin_set_pin(uuid, text) from public;
grant execute on function public.admin_set_pin(uuid, text) to authenticated;

-- ------------------------------------------------------------------ the list
-- The only route by which a PIN leaves the database. Employees calling this
-- get nothing; the app hides the section from them, but the rule lives here.
create or replace function public.admin_list_users()
returns table (id uuid, name text, role public.user_role, active boolean, pin text, can_log_in boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
    select u.id, u.name, u.role, u.active, u.pin_plain,
           -- A row without an auth user cannot sign in, whatever its PIN.
           (u.auth_user_id is not null) as can_log_in
      from public.users u
     order by u.active desc, u.name;
end;
$$;
revoke execute on function public.admin_list_users() from public;
grant execute on function public.admin_list_users() to authenticated;
