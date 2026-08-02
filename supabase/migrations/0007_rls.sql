-- Helpers -------------------------------------------------------------
create function public.current_app_user() returns public.users
language sql stable security definer set search_path = public as $$
  select * from public.users where auth_user_id = auth.uid() limit 1;
$$;

-- current_app_user() returns the full users row (incl pin_hash) and is SECURITY DEFINER,
-- so it must NOT be client-callable — lock EXECUTE to service_role only.
revoke execute on function public.current_app_user() from public;
grant execute on function public.current_app_user() to service_role;

create function public.current_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.users where auth_user_id = auth.uid() limit 1;
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_role() in ('admin','owner');
$$;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_role() = 'owner';
$$;

create function public.is_app_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where auth_user_id = auth.uid() and active);
$$;

-- Enable RLS ----------------------------------------------------------
alter table public.sizes                  enable row level security;
alter table public.users                  enable row level security;
alter table public.products               enable row level security;
alter table public.product_sizes          enable row level security;
alter table public.stock                  enable row level security;
alter table public.orders                 enable row level security;
alter table public.order_lines            enable row level security;
alter table public.manufacturing_records  enable row level security;
alter table public.shifts                 enable row level security;
alter table public.stock_movements        enable row level security;

-- Read-for-authenticated on operational + reference tables ------------
create policy read_auth on public.sizes                 for select to authenticated using (public.is_app_user());
create policy read_auth on public.products              for select to authenticated using (public.is_app_user());
create policy read_auth on public.product_sizes         for select to authenticated using (public.is_app_user());
create policy read_auth on public.stock                 for select to authenticated using (public.is_app_user());
create policy read_auth on public.orders                for select to authenticated using (public.is_app_user());
create policy read_auth on public.order_lines           for select to authenticated using (public.is_app_user());
create policy read_auth on public.manufacturing_records for select to authenticated using (public.is_app_user());
create policy read_auth on public.stock_movements       for select to authenticated using (public.is_app_user());

-- users: readable by any authenticated app user; pin_hash hidden via grants
create policy read_users on public.users for select to authenticated using (public.is_app_user());

-- shifts: own rows for everyone; all rows for admin/owner ------------
create policy shifts_select_own on public.shifts for select to authenticated
  using (user_id = (select id from public.users where auth_user_id = auth.uid()) or public.is_admin());
create policy shifts_insert_own on public.shifts for insert to authenticated
  with check (user_id = (select id from public.users where auth_user_id = auth.uid()));
create policy shifts_update_own on public.shifts for update to authenticated
  using (user_id = (select id from public.users where auth_user_id = auth.uid()))
  with check (user_id = (select id from public.users where auth_user_id = auth.uid()));

-- Column-level: never expose pin_hash to authenticated clients --------
revoke select on public.users from authenticated;
grant select (id, auth_user_id, name, role, active, created_at) on public.users to authenticated;
