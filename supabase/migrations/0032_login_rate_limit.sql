-- Brute-force protection for the PIN login.
--
-- A 4-digit PIN is 10,000 guesses and the login function had no ceiling at all,
-- so the whole keyspace was minutes away for anyone who found the endpoint.
--
-- THE DESIGN POINT: the warehouse is behind one public IP. Every person on the
-- floor shares an address, so a naive per-IP lockout would lock out the site
-- because one person mistyped three times. Three rules follow from that:
--
--   * only FAILURES are counted — a busy day of successful logins costs nothing
--   * a success CLEARS the count — somebody getting in proves it is the floor,
--     not a script
--   * the threshold is GENEROUS — 20 failures in 15 minutes, which no shift
--     will reach by accident and which still caps an attacker at 80 guesses an
--     hour, turning minutes into days
--
-- The window runs from the FIRST failure, not the last, so a blocked address
-- always frees itself within 15 minutes. Blocking until 15 minutes after the
-- last failure would let an attacker hold the floor out indefinitely by
-- knocking once a minute — the denial-of-service would be worse than the
-- attack it prevented.
create table public.login_attempts (
  ip               text primary key,
  failures         int not null default 0 check (failures >= 0),
  first_failure_at timestamptz not null default now(),
  last_failure_at  timestamptz not null default now()
);

-- No policies and no grants to authenticated or anon. Reading this table would
-- tell an attacker how much budget is left; writing it would let them clear
-- their own counter. Everything goes through the functions below, which are
-- callable only by the service role — that is, only by the login function.
alter table public.login_attempts enable row level security;
grant select, insert, update, delete on public.login_attempts to service_role;

-- A caller with no x-forwarded-for shares one bucket rather than escaping the
-- limit. Stricter than letting it through, which is the right way round.
create function public._login_key(p_ip text) returns text
language sql immutable as $$ select coalesce(nullif(trim(p_ip), ''), 'unknown') $$;

-- May this address still try? Also expires a stale window, so the count a
-- caller sees is always the current one.
create function public.login_gate(p_ip text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_key text := public._login_key(p_ip);
  v_threshold constant int := 20;
  v_window constant interval := interval '15 minutes';
  v_row public.login_attempts;
begin
  select * into v_row from public.login_attempts where ip = v_key;
  if not found then
    return jsonb_build_object('allowed', true, 'failures', 0, 'retry_after', 0);
  end if;

  if now() - v_row.first_failure_at >= v_window then
    delete from public.login_attempts where ip = v_key;
    return jsonb_build_object('allowed', true, 'failures', 0, 'retry_after', 0);
  end if;

  if v_row.failures >= v_threshold then
    return jsonb_build_object(
      'allowed', false, 'failures', v_row.failures,
      -- Seconds left in the window, rounded up so a hint of 0 never means "wait".
      'retry_after', greatest(1, ceil(extract(epoch from (v_row.first_failure_at + v_window - now())))::int));
  end if;

  return jsonb_build_object('allowed', true, 'failures', v_row.failures, 'retry_after', 0);
end; $$;

-- One wrong PIN from this address.
create function public.login_failed(p_ip text) returns void
language plpgsql security definer set search_path = public as $$
declare v_key text := public._login_key(p_ip);
begin
  insert into public.login_attempts (ip, failures) values (v_key, 1)
  on conflict (ip) do update set
    -- A failure arriving after the window closed starts a new window rather
    -- than resuming the old count.
    failures = case when now() - public.login_attempts.first_failure_at >= interval '15 minutes'
                    then 1 else public.login_attempts.failures + 1 end,
    first_failure_at = case when now() - public.login_attempts.first_failure_at >= interval '15 minutes'
                            then now() else public.login_attempts.first_failure_at end,
    last_failure_at = now();
end; $$;

-- Somebody got in, so this address is the floor and not a script.
create function public.login_succeeded(p_ip text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.login_attempts where ip = public._login_key(p_ip);
end; $$;

revoke execute on function public._login_key(text) from public;
revoke execute on function public.login_gate(text) from public;
revoke execute on function public.login_failed(text) from public;
revoke execute on function public.login_succeeded(text) from public;
grant execute on function public.login_gate(text) to service_role;
grant execute on function public.login_failed(text) to service_role;
grant execute on function public.login_succeeded(text) to service_role;
