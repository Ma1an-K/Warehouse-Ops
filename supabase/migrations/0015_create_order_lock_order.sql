-- Fix an ABBA deadlock between create_order and set_stock_quantity.
--
-- create_order previously INSERTed the order_line (which takes an FK KEY-SHARE lock
-- on the products row) and only THEN took the per-(product,size) stock advisory lock.
-- set_stock_quantity takes the stock advisory lock FIRST and then `FOR UPDATE` on the
-- products/product_sizes rows. Opposite acquisition order → on some interleavings the
-- two deadlock (Postgres kills one; its RPC returns an error).
--
-- Fix: establish one global rule — acquire the stock advisory lock for a (product,size)
-- BEFORE touching that product's rows. So create_order now takes the advisory lock
-- before inserting the order_line. Behaviour is otherwise identical.
create or replace function public.create_order(
  p_customer text, p_invoice text, p_allocate boolean, p_lines jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customer text := trim(coalesce(p_customer, ''));
  v_actor uuid; v_order uuid; v_line jsonb;
  v_pid uuid; v_size text; v_qty int;
  v_current int; v_take int;
  v_seen text[] := '{}'; v_key text;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  -- validate cheap fields before taking the global lock
  if v_customer = '' then return jsonb_build_object('ok', false, 'error_code', 'NAME_REQUIRED'); end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then return jsonb_build_object('ok', false, 'error_code', 'NO_LINES'); end if;

  perform public._order_create_lock();

  -- validate all lines before any write
  for v_line in select value from jsonb_array_elements(p_lines) loop
    begin
      v_pid := (v_line->>'product_id')::uuid;
      v_qty := (v_line->>'qty')::int;
    exception when invalid_text_representation then
      return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE');
    end;
    v_size := v_line->>'size_code';
    if v_qty is null or v_qty <= 0 then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    if not exists (
      select 1 from public.products p join public.product_sizes ps on ps.product_id = p.id
      where p.id = v_pid and p.active and p.company = 'KC' and ps.size_code = v_size
    ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    v_key := v_pid::text || ':' || v_size;
    if v_key = any(v_seen) then return jsonb_build_object('ok', false, 'error_code', 'DUP_LINE'); end if;
    v_seen := array_append(v_seen, v_key);
  end loop;

  insert into public.orders (customer_name, invoice_number, status, allocate_on)
    -- null p_allocate → do NOT allocate (conservative; the app always sends an explicit boolean)
    values (v_customer, nullif(p_invoice, ''), 'in_progress', coalesce(p_allocate, false))
    returning id into v_order;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_pid := (v_line->>'product_id')::uuid;
    v_size := v_line->>'size_code';
    v_qty := (v_line->>'qty')::int;
    -- Take the stock lock BEFORE inserting the order_line (whose FK locks the products
    -- row), so lock ordering matches set_stock_quantity (advisory lock first).
    if coalesce(p_allocate, false) then
      perform public._stock_advisory_lock(v_pid, v_size);
    end if;
    insert into public.order_lines (order_id, product_id, size_code, qty_needed, qty_allocated)
      values (v_order, v_pid, v_size, v_qty, 0);
    if coalesce(p_allocate, false) then
      select coalesce((select quantity from public.stock where product_id = v_pid and size_code = v_size), 0) into v_current;
      v_take := least(v_qty, v_current);
      if v_take > 0 then
        update public.stock set quantity = quantity - v_take where product_id = v_pid and size_code = v_size;
        update public.order_lines set qty_allocated = v_take where order_id = v_order and product_id = v_pid and size_code = v_size;
        perform public.log_stock_movement(v_pid, v_size, -v_take, 'scan', v_order, v_actor);
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'order_id', v_order);
end; $$;
