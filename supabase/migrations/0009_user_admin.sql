create function public.admin_set_role(p_user uuid, p_role public.user_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if (select role from public.users where id = p_user) in ('admin','owner') and not public.is_owner() then
    raise exception 'FORBIDDEN';
  end if;
  if p_role in ('admin','owner') and not public.is_owner() then
    raise exception 'FORBIDDEN'; -- only owner may grant admin/owner
  end if;
  update public.users set role = p_role where id = p_user;
end;
$$;

create function public.admin_deactivate_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if (select role from public.users where id = p_user) in ('admin','owner') and not public.is_owner() then
    raise exception 'FORBIDDEN';
  end if;
  update public.users set active = false where id = p_user;
end;
$$;

create function public.admin_create_user(p_name text, p_role public.user_role, p_pin text)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_role in ('admin','owner') and not public.is_owner() then raise exception 'FORBIDDEN'; end if;
  insert into public.users (name, role) values (p_name, p_role) returning id into new_id;
  perform public.set_user_pin(new_id, p_pin);
  return new_id;
end;
$$;
