-- Which people appear on the Reports > Timesheets page.
--
-- Not everyone with a login logs hours — office and admin accounts would otherwise
-- clutter the employee pills. This is a DISPLAY preference only: the accountant's
-- xlsx export still contains a sheet for anyone who actually worked in the range,
-- because silently dropping someone from payroll would be a far worse failure than
-- an extra pill.
alter table public.users
  add column show_in_timesheets boolean not null default true;

create function public.admin_set_timesheet_visibility(p_user uuid, p_show boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.users set show_in_timesheets = coalesce(p_show, true) where id = p_user;
end;
$$;

revoke execute on function public.admin_set_timesheet_visibility(uuid, boolean) from public;
grant execute on function public.admin_set_timesheet_visibility(uuid, boolean) to authenticated;

-- The column is readable by any authenticated app user: `users` already exposes
-- id/name/role/active to authenticated (0007), and this is no more sensitive.
grant select (show_in_timesheets) on public.users to authenticated;
