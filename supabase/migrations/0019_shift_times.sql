-- Section 6: shifts.total_hours is a generated column with no guard —
-- time_out < time_in would store NEGATIVE hours and silently corrupt every
-- payroll total that sums it. The form rejects this too; this makes it
-- impossible from any client. Overnight shifts are not supported.
alter table public.shifts add constraint shifts_out_after_in
  check (time_in is null or time_out is null or time_out > time_in);
