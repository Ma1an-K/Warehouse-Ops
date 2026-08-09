-- INTERNAL: does not gate is_app_user() itself. Revoked from public; only call from
-- RPCs that have already authorized the caller (e.g. delete_order, and 3C edit later).
-- Return one line's allocation to stock (used by delete + 3C edit).
create function public._return_line_allocation(p_line uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pid uuid; v_size text; v_alloc int; v_order uuid;
begin
  select product_id, size_code, qty_allocated, order_id into v_pid, v_size, v_alloc, v_order
    from public.order_lines where id = p_line;
  if v_alloc is null or v_alloc <= 0 then return; end if;
  perform public._stock_advisory_lock(v_pid, v_size);
  insert into public.stock (product_id, size_code, quantity) values (v_pid, v_size, v_alloc)
    on conflict (product_id, size_code) do update set quantity = public.stock.quantity + v_alloc;
  perform public.log_stock_movement(v_pid, v_size, v_alloc, 'delete', v_order, p_actor);
  update public.order_lines set qty_allocated = 0 where id = p_line;
end; $$;
revoke execute on function public._return_line_allocation(uuid, uuid) from public;

-- Read-only reconciliation plan for an order (advisory; no locks, no mutation).
create function public._reconcile_plan(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with short as (
    select ol.product_id, p.name as product_name, ol.size_code,
           (ol.qty_needed - ol.qty_allocated) as shortfall,
           coalesce((select quantity from public.stock s where s.product_id = ol.product_id and s.size_code = ol.size_code), 0) as stock
    from public.order_lines ol join public.products p on p.id = ol.product_id
    where ol.order_id = p_order and ol.qty_allocated < ol.qty_needed
  ), calc as (
    select product_id, product_name, size_code, shortfall,
           least(shortfall, stock) as from_stock,
           shortfall - least(shortfall, stock) as to_manufacture
    from short
  )
  select jsonb_build_object(
    'already_full', not exists (select 1 from calc),
    'needs_manufacture', exists (select 1 from calc where to_manufacture > 0),
    'from_stock', coalesce((select jsonb_agg(jsonb_build_object('product_id', product_id, 'product_name', product_name, 'size', size_code, 'qty', from_stock)) from calc where from_stock > 0), '[]'::jsonb),
    'to_manufacture', coalesce((select jsonb_agg(jsonb_build_object('product_id', product_id, 'product_name', product_name, 'size', size_code, 'qty', to_manufacture)) from calc where to_manufacture > 0), '[]'::jsonb)
  );
$$;
revoke execute on function public._reconcile_plan(uuid) from public;

create function public.wrap_order_plan(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status public.order_status;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'in_progress' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;
  return jsonb_build_object('ok', true, 'plan', public._reconcile_plan(p_order));
end; $$;
revoke execute on function public.wrap_order_plan(uuid) from public;
grant execute on function public.wrap_order_plan(uuid) to authenticated;

create function public.wrap_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_status public.order_status; v_actor uuid; v_line record; v_current int; v_take int; v_short int;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'in_progress' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;

  perform public._order_create_lock();

  for v_line in
    select id, product_id, size_code, qty_needed, qty_allocated
    from public.order_lines where order_id = p_order and qty_allocated < qty_needed
    order by product_id, size_code
  loop
    perform public._stock_advisory_lock(v_line.product_id, v_line.size_code);
    v_short := v_line.qty_needed - v_line.qty_allocated;
    select coalesce((select quantity from public.stock where product_id = v_line.product_id and size_code = v_line.size_code), 0) into v_current;
    v_take := least(v_short, v_current);
    if v_take > 0 then
      update public.stock set quantity = quantity - v_take where product_id = v_line.product_id and size_code = v_line.size_code;
      update public.order_lines set qty_allocated = qty_allocated + v_take where id = v_line.id;
      perform public.log_stock_movement(v_line.product_id, v_line.size_code, -v_take, 'wrap', p_order, v_actor);
      v_short := v_short - v_take;
    end if;
    if v_short > 0 then
      insert into public.manufacturing_records (company, made_on, product_id, size_code, quantity, source)
        values ('KC', (now() at time zone 'Australia/Melbourne')::date, v_line.product_id, v_line.size_code, v_short, 'wrap_inferred');
      update public.order_lines set qty_allocated = qty_needed where id = v_line.id;
    end if;
  end loop;

  update public.orders set status = 'wrapped', wrapped_at = now() where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;
revoke execute on function public.wrap_order(uuid) from public;
grant execute on function public.wrap_order(uuid) to authenticated;

-- send_order + delete_order (tested in Task 2)
create function public.send_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status public.order_status;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'wrapped' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;
  update public.orders set status = 'completed', sent_at = now() where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;
revoke execute on function public.send_order(uuid) from public;
grant execute on function public.send_order(uuid) to authenticated;

create function public.delete_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status public.order_status; v_actor uuid; v_line record;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status = 'completed' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;

  perform public._order_create_lock();
  for v_line in select id from public.order_lines where order_id = p_order order by product_id, size_code loop
    perform public._return_line_allocation(v_line.id, v_actor);
  end loop;
  delete from public.orders where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;
revoke execute on function public.delete_order(uuid) from public;
grant execute on function public.delete_order(uuid) to authenticated;
