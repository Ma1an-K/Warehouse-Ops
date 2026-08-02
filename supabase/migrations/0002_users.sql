create extension if not exists pgcrypto;

create type public.user_role as enum ('employee', 'admin', 'owner');

create table public.users (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  name          text not null,
  role          public.user_role not null default 'employee',
  pin_hash      text,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- RLS on at creation: deny-all to non-service roles until policies are added in 0007_rls.
-- (No table is ever exposed without RLS, even mid-build.)
alter table public.users enable row level security;

-- Least privilege: authenticated may only READ users (further column-restricted in
-- 0007_rls so pin_hash is never exposed). ALL user writes go through the role-gated
-- security-definer admin_* RPCs. service_role (test harness + edge functions) gets full DML.
grant select on public.users to authenticated;
grant select, insert, update, delete on public.users to service_role;

-- NOTE: no auth_credentials table. The login Edge Function mints a session via the
-- Supabase admin generateLink + verifyOtp flow keyed off users.auth_user_id, so no
-- backing password is ever stored (see 0010/login function + the foundation spec).
