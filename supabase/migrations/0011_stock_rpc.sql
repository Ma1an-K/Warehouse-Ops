-- Every active KC product×size, with missing stock shown as 0. security_invoker so
-- the querying user's RLS on the underlying tables applies.
create view public.stock_levels
with (security_invoker = true) as
  select p.id as product_id, p.name as product_name, ps.size_code,
         coalesce(s.quantity, 0)::int as quantity
  from public.products p
  join public.product_sizes ps on ps.product_id = p.id
  left join public.stock s on s.product_id = p.id and s.size_code = ps.size_code
  where p.active and p.company = 'KC';

grant select on public.stock_levels to authenticated;
grant select on public.stock_levels to service_role;

-- Shared advisory-lock key for ALL writers that mutate stock for a (product,size).
-- Every stock-writing RPC (this one + future Orders/Manufacturing RPCs) MUST call this
-- so they serialize against each other on the same key.
create function public._stock_advisory_lock(p_product uuid, p_size text) returns void
language sql set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended(p_product::text || ':' || p_size, 0));
$$;
revoke execute on function public._stock_advisory_lock(uuid, text) from public;

-- Atomic, conflict-guarded stock correction (project-wide concurrency invariant).
create function public.set_stock_quantity(
  p_product uuid, p_size text, p_new_qty int, p_expected_qty int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_current int; v_actor uuid;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  if p_new_qty < 0 then return jsonb_build_object('ok', false, 'error_code', 'NEGATIVE'); end if;

  perform public._stock_advisory_lock(p_product, p_size);

  -- validate target UNDER the lock; FOR UPDATE OF p, ps makes a concurrent
  -- admin deactivate / size-removal serialize against this correction.
  if not exists (
    select 1 from public.products p
    join public.product_sizes ps on ps.product_id = p.id
    where p.id = p_product and p.active and p.company = 'KC' and ps.size_code = p_size
    for update of p, ps
  ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_TARGET'); end if;

  select coalesce((select quantity from public.stock where product_id = p_product and size_code = p_size), 0) into v_current;
  if v_current <> p_expected_qty then
    return jsonb_build_object('ok', false, 'error_code', 'STOCK_CHANGED', 'detail', v_current::text);
  end if;

  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;  -- Fix M-4: explicit guard

  insert into public.stock (product_id, size_code, quantity) values (p_product, p_size, p_new_qty)
    on conflict (product_id, size_code) do update set quantity = excluded.quantity;
  perform public.log_stock_movement(p_product, p_size, p_new_qty - v_current, 'correction', null, v_actor);
  return jsonb_build_object('ok', true);
end; $$;

revoke execute on function public.set_stock_quantity(uuid, text, int, int) from public;
grant execute on function public.set_stock_quantity(uuid, text, int, int) to authenticated;

-- Live updates on stock changes.
alter publication supabase_realtime add table public.stock;
