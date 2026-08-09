create type public.company as enum ('KC', 'KH');

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  colour_hex  text check (colour_hex ~ '^#[0-9A-Fa-f]{6}$'),
  company     public.company not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create unique index products_active_name_uniq
  on public.products (company, lower(name)) where active;

-- RLS on at creation (deny-all until 0007_rls policies). authenticated may only READ;
-- catalog/stock writes go through security-definer RPCs. service_role gets full DML.
alter table public.products enable row level security;
grant select on public.products to authenticated;
grant select, insert, update, delete on public.products to service_role;

create table public.product_sizes (
  product_id  uuid not null references public.products(id) on delete cascade,
  size_code   text not null references public.sizes(code),
  primary key (product_id, size_code)
);

alter table public.product_sizes enable row level security;
grant select on public.product_sizes to authenticated;
grant select, insert, update, delete on public.product_sizes to service_role;

create table public.stock (
  product_id  uuid not null references public.products(id) on delete cascade,
  size_code   text not null references public.sizes(code),
  quantity    int not null default 0 check (quantity >= 0),
  primary key (product_id, size_code)
);

alter table public.stock enable row level security;
grant select on public.stock to authenticated;
grant select, insert, update, delete on public.stock to service_role;
