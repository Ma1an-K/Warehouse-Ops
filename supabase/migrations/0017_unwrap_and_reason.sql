-- Section 3C part 1: give _return_line_allocation an explicit movement reason, and
-- add unwrap_order so a wrapped order can be moved back for correction.
--
-- The reason parameter matters for the audit log: editing returns stock for a
-- QUANTITY REDUCTION, where the hardcoded 'delete' would be a lie.

drop function public._return_line_allocation(uuid, uuid);

create function public._return_line_allocation(p_line uuid, p_actor uuid, p_reason public.movement_reason)
returns void language plpgsql security definer set search_path = public as $$
declare v_pid uuid; v_size text; v_alloc int; v_order uuid;
begin
  select product_id, size_code, qty_allocated, order_id into v_pid, v_size, v_alloc, v_order
    from public.order_lines where id = p_line;
  if v_alloc is null or v_alloc <= 0 then return; end if;
  perform public._stock_advisory_lock(v_pid, v_size);
  insert into public.stock (product_id, size_code, quantity) values (v_pid, v_size, v_alloc)
    on conflict (product_id, size_code) do update set quantity = public.stock.quantity + v_alloc;
  perform public.log_stock_movement(v_pid, v_size, v_alloc, p_reason, v_order, p_actor);
  update public.order_lines set qty_allocated = 0 where id = p_line;
end; $$;
revoke execute on function public._return_line_allocation(uuid, uuid, public.movement_reason) from public;

-- delete_order must pass its reason explicitly now. Behaviour is otherwise unchanged.
create or replace function public.delete_order(p_order uuid) returns jsonb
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
    perform public._return_line_allocation(v_line.id, v_actor, 'delete');
  end loop;
  delete from public.orders where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;

-- Wrapped -> in_progress. Pure status flip: the allocated boxes stay on the order,
-- so there is no stock change and no movement (the mirror of send_order).
create function public.unwrap_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status public.order_status;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'wrapped' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;
  update public.orders set status = 'in_progress', wrapped_at = null where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;
revoke execute on function public.unwrap_order(uuid) from public;
grant execute on function public.unwrap_order(uuid) to authenticated;
