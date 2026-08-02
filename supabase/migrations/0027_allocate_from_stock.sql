-- One-tap allocation of live stock to a single order line.
--
-- Deliberately its own RPC rather than a call to edit_order. edit_order is
-- declarative: it applies a whole line set and would happily undo another
-- worker's change if the caller's copy of the order were stale. A one-tap
-- button must never carry that risk, so this reads the line under lock and
-- moves at most what is short and at most what is on the shelf.
--
-- Empty-bottle lines are never stocked, so they are refused outright.
create function public.allocate_from_stock(p_order uuid, p_product uuid, p_size text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_status public.order_status;
  v_line_id uuid; v_needed int; v_alloc int; v_empty boolean;
  v_short int; v_stock int; v_take int;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  select o.status into v_status from public.orders o where o.id = p_order for update;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'in_progress' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;

  select ol.id, ol.qty_needed, ol.qty_allocated, ol.is_empty
    into v_line_id, v_needed, v_alloc, v_empty
    from public.order_lines ol
    where ol.order_id = p_order and ol.product_id = p_product and ol.size_code = p_size and not ol.is_empty
    for update;
  if v_line_id is null then return jsonb_build_object('ok', false, 'error_code', 'NO_LINE'); end if;

  v_short := v_needed - v_alloc;
  if v_short <= 0 then return jsonb_build_object('ok', false, 'error_code', 'ALREADY_FULL'); end if;

  perform public._stock_advisory_lock(p_product, p_size);
  select coalesce((select quantity from public.stock s
                    where s.product_id = p_product and s.size_code = p_size), 0)
    into v_stock;

  v_take := least(v_short, v_stock);
  if v_take <= 0 then
    return jsonb_build_object('ok', false, 'error_code', 'NO_STOCK', 'short', v_short);
  end if;

  update public.stock set quantity = quantity - v_take
   where product_id = p_product and size_code = p_size;
  update public.order_lines set qty_allocated = v_alloc + v_take where id = v_line_id;
  -- Same movement reason as create_order's allocation: boxes leaving the shelf
  -- for an order, not a stock correction.
  perform public.log_stock_movement(p_product, p_size, -v_take, 'scan', p_order, v_actor);

  return jsonb_build_object('ok', true, 'allocated', v_take, 'still_short', v_short - v_take);
end; $$;

revoke execute on function public.allocate_from_stock(uuid, uuid, text) from public;
grant execute on function public.allocate_from_stock(uuid, uuid, text) to authenticated;
