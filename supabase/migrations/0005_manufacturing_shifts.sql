create type public.mfg_source as enum ('manual', 'wrap_inferred');

create table public.manufacturing_records (
  id          uuid primary key default gen_random_uuid(),
  company     public.company not null,
  made_on     date not null,
  product_id  uuid not null references public.products(id),
  size_code   text references public.sizes(code),
  quantity    int not null check (quantity > 0),
  source      public.mfg_source not null default 'manual',
  created_at  timestamptz not null default now()
);
create index mfg_made_on_idx on public.manufacturing_records(company, made_on);

-- RLS: writes go via RPC; authenticated may only READ.
alter table public.manufacturing_records enable row level security;
grant select on public.manufacturing_records to authenticated;
grant select, insert, update, delete on public.manufacturing_records to service_role;

create table public.shifts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  work_date   date not null,
  time_in     time,
  time_out    time,
  total_hours numeric generated always as (
    case when time_in is not null and time_out is not null
         then round(extract(epoch from (time_out - time_in)) / 3600.0, 4)
         else null end
  ) stored,
  unique (user_id, work_date)
);

-- RLS: workers write their OWN rows directly; authenticated gets full DML.
alter table public.shifts enable row level security;
grant select, insert, update, delete on public.shifts to authenticated;
grant select, insert, update, delete on public.shifts to service_role;
