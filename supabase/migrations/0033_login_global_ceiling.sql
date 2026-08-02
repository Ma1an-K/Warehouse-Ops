-- A ceiling that does not care which address the guesses came from.
--
-- The per-address limit in 0032 bounds ONE machine. It keys off cf-connecting-ip,
-- which a caller cannot forge — Cloudflare fronts every Edge Function and
-- refuses a request that supplies that header — so a single attacker really is
-- held to 20 guesses per 15 minutes. But an attacker with a SPREAD of addresses
-- (a proxy pool, a botnet, a phone re-tethering for a new IP) collects a fresh
-- 20 from each and walks the 10,000-guess keyspace regardless.
--
-- So: at most 60 failed logins in 15 minutes across everybody. That is roughly
-- 41 hours to exhaust a 4-digit PIN instead of minutes, and no warehouse day
-- reaches it — six people would each have to get their PIN wrong ten times
-- inside a quarter of an hour.
--
-- THE TRADE-OFF, STATED PLAINLY: this is the one control here that an attacker
-- can turn against the floor. Sixty deliberate wrong guesses locks everyone out
-- for up to fifteen minutes. That is a denial of service, and it is the price
-- of a ceiling that cannot be spoofed around. It self-heals — the window always
-- expires, there is nothing to unlock by hand — and being unable to log in for
-- a quarter of an hour is a smaller harm than somebody guessing their way in.
-- If that balance is ever wrong, v_global_threshold below is the single number
-- to change; past about 400 the ceiling stops meaning anything.
--
-- The tally is its own row rather than a sum over login_attempts, because
-- login_succeeded deletes an address's row. Summing would let anyone holding a
-- valid PIN shave their own failures off the ceiling between bursts.
create table public.login_failure_window (
  only_row     boolean primary key default true check (only_row),
  failures     int not null default 0 check (failures >= 0),
  window_start timestamptz not null default now()
);

alter table public.login_failure_window enable row level security;
grant select, insert, update, delete on public.login_failure_window to service_role;

create or replace function public.login_gate(p_ip text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_key text := public._login_key(p_ip);
  v_threshold constant int := 20;
  v_global_threshold constant int := 60;
  v_window constant interval := interval '15 minutes';
  v_row public.login_attempts;
  v_all public.login_failure_window;
begin
  select * into v_all from public.login_failure_window where only_row;
  if found
     and now() - v_all.window_start < v_window
     and v_all.failures >= v_global_threshold then
    return jsonb_build_object(
      'allowed', false, 'failures', v_all.failures,
      'retry_after', greatest(1, ceil(extract(epoch from (v_all.window_start + v_window - now())))::int));
  end if;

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

-- Every failure counts twice: once against the address, once against everybody.
create or replace function public.login_failed(p_ip text) returns void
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

  insert into public.login_failure_window (only_row, failures) values (true, 1)
  on conflict (only_row) do update set
    failures = case when now() - public.login_failure_window.window_start >= interval '15 minutes'
                    then 1 else public.login_failure_window.failures + 1 end,
    window_start = case when now() - public.login_failure_window.window_start >= interval '15 minutes'
                        then now() else public.login_failure_window.window_start end;
end; $$;
