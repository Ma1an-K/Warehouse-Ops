create type public.order_status as enum ('in_progress', 'wrapped', 'completed');

create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  customer_name   text not null,
  invoice_number  text,
  status          public.order_status not null default 'in_progress',
  allocate_on     boolean not null default true,
  created_at      timestamptz not null default now(),
  wrapped_at      timestamptz,
  sent_at         timestamptz
);

-- RLS on at creation (deny-all until 0007_rls policies). authenticated may only READ;
-- order writes go through security-definer RPCs. service_role gets full DML.
alter table public.orders enable row level security;
grant select on public.orders to authenticated;
grant select, insert, update, delete on public.orders to service_role;

create index orders_status_idx on public.orders(status);

create table public.order_lines (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  product_id    uuid not null references public.products(id),
  size_code     text not null references public.sizes(code),
  qty_needed    int not null check (qty_needed > 0),
  qty_allocated int not null default 0 check (qty_allocated >= 0),
  unique (order_id, product_id, size_code)
);

-- RLS on at creation (deny-all until 0007_rls policies). authenticated may only READ;
-- order writes go through security-definer RPCs. service_role gets full DML.
alter table public.order_lines enable row level security;
grant select on public.order_lines to authenticated;
grant select, insert, update, delete on public.order_lines to service_role;

create index order_lines_order_id_idx on public.order_lines(order_id);
