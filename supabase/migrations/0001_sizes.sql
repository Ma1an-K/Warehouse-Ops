create table public.sizes (
  code           text primary key,
  pack_size      int  not null check (pack_size > 0),
  box_weight_kg  numeric not null check (box_weight_kg > 0),
  sort_order     int  not null
);

-- RLS on at creation (deny-all until 0007_rls adds a read policy for authenticated).
alter table public.sizes enable row level security;
grant select on public.sizes to authenticated, service_role;
