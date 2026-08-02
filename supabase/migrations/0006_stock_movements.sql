create type public.movement_reason as enum ('scan','manufacture','wrap','delete','correction');

create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products(id),
  size_code   text not null references public.sizes(code),
  delta       int not null,
  reason      public.movement_reason not null,
  order_id    uuid references public.orders(id) on delete set null,
  actor       uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements(product_id, size_code);

alter table public.stock_movements enable row level security;
grant select on public.stock_movements to authenticated;
grant select, insert, update, delete on public.stock_movements to service_role;

create function public.log_stock_movement(
  p_product uuid, p_size text, p_delta int,
  p_reason public.movement_reason, p_order uuid, p_actor uuid
) returns uuid
language sql security definer set search_path = public as $$
  insert into public.stock_movements (product_id, size_code, delta, reason, order_id, actor)
  values (p_product, p_size, p_delta, p_reason, p_order, p_actor)
  returning id;
$$;

-- SECURITY: this is a mutating SECURITY DEFINER function. Postgres grants EXECUTE to
-- PUBLIC by default, which would let any logged-in user forge audit rows. Lock it to
-- service_role only. The operation RPCs that legitimately log movements (built in feature
-- sections) are themselves SECURITY DEFINER and call this as the function owner, so they
-- are unaffected by this revoke.
revoke execute on function public.log_stock_movement(uuid, text, int, public.movement_reason, uuid, uuid) from public;
grant execute on function public.log_stock_movement(uuid, text, int, public.movement_reason, uuid, uuid) to service_role;
