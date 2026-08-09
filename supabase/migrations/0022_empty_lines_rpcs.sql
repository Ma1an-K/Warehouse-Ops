-- create_order and edit_order accept a per-line empty flag. Empty lines are
-- written already fully allocated, consume no stock and log no movement.
-- The flag lives inside p_lines, so both signatures are unchanged.

create or replace function public.create_order(
  p_customer text, p_invoice text, p_allocate boolean, p_lines jsonb, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customer text := trim(coalesce(p_customer, ''));
  v_actor uuid; v_order uuid; v_line jsonb;
  v_pid uuid; v_size text; v_qty int; v_empty boolean;
  v_current int; v_take int;
  v_seen text[] := '{}'; v_key text;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  if v_customer = '' then return jsonb_build_object('ok', false, 'error_code', 'NAME_REQUIRED'); end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then return jsonb_build_object('ok', false, 'error_code', 'NO_LINES'); end if;

  perform public._order_create_lock();

  for v_line in select value from jsonb_array_elements(p_lines) loop
    begin
      v_pid := (v_line->>'product_id')::uuid;
      v_qty := (v_line->>'qty')::int;
      v_empty := coalesce((v_line->>'empty')::boolean, false);
    exception when invalid_text_representation then
      return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE');
    end;
    v_size := v_line->>'size_code';
    if v_qty is null or v_qty <= 0 then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    if not exists (
      select 1 from public.products p join public.product_sizes ps on ps.product_id = p.id
      where p.id = v_pid and p.active and p.company = 'KC' and ps.size_code = v_size
    ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    -- identity includes the flag: both variants of one product+size are legal
    v_key := v_pid::text || ':' || v_size || ':' || v_empty::text;
    if v_key = any(v_seen) then return jsonb_build_object('ok', false, 'error_code', 'DUP_LINE'); end if;
    v_seen := array_append(v_seen, v_key);
  end loop;

  insert into public.orders (customer_name, invoice_number, status, allocate_on, notes)
    values (v_customer, nullif(p_invoice, ''), 'in_progress', coalesce(p_allocate, false),
            nullif(trim(coalesce(p_notes, '')), ''))
    returning id into v_order;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_pid := (v_line->>'product_id')::uuid;
    v_size := v_line->>'size_code';
    v_qty := (v_line->>'qty')::int;
    v_empty := coalesce((v_line->>'empty')::boolean, false);

    if v_empty then
      -- Bottles, not boxes. Never stocked, so recorded already complete: no lock,
      -- no stock read, no movement. This is what keeps wrap_order unaware of them.
      insert into public.order_lines (order_id, product_id, size_code, qty_needed, qty_allocated, is_empty)
        values (v_order, v_pid, v_size, v_qty, v_qty, true);
      continue;
    end if;

    if coalesce(p_allocate, false) then
      perform public._stock_advisory_lock(v_pid, v_size);
    end if;
    insert into public.order_lines (order_id, product_id, size_code, qty_needed, qty_allocated, is_empty)
      values (v_order, v_pid, v_size, v_qty, 0, false);
    if coalesce(p_allocate, false) then
      select coalesce((select quantity from public.stock where product_id = v_pid and size_code = v_size), 0) into v_current;
      v_take := least(v_qty, v_current);
      if v_take > 0 then
        update public.stock set quantity = quantity - v_take where product_id = v_pid and size_code = v_size;
        update public.order_lines set qty_allocated = v_take
          where order_id = v_order and product_id = v_pid and size_code = v_size and is_empty = false;
        perform public.log_stock_movement(v_pid, v_size, -v_take, 'scan', v_order, v_actor);
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'order_id', v_order);
end; $$;

create or replace function public.edit_order(
  p_order uuid, p_customer text, p_invoice text, p_lines jsonb, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customer text := trim(coalesce(p_customer, ''));
  v_actor uuid; v_status public.order_status;
  v_el jsonb; v_pid uuid; v_size text; v_needed int; v_want int; v_empty boolean;
  v_seen text[] := '{}'; v_key text;
  v_gone record;
  v_line_id uuid; v_cur int; v_take int; v_give int; v_stock int;
  v_short jsonb := '[]'::jsonb;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'in_progress' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;

  if v_customer = '' then return jsonb_build_object('ok', false, 'error_code', 'NAME_REQUIRED'); end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then return jsonb_build_object('ok', false, 'error_code', 'NO_LINES'); end if;

  for v_el in select value from jsonb_array_elements(p_lines) loop
    begin
      v_pid := (v_el->>'product_id')::uuid;
      v_needed := (v_el->>'qty_needed')::int;
      v_want := (v_el->>'qty_allocated')::int;
      v_empty := coalesce((v_el->>'is_empty')::boolean, false);
    exception when invalid_text_representation then
      return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE');
    end;
    v_size := v_el->>'size_code';
    if v_needed is null or v_needed <= 0 then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    if v_want is null or v_want < 0 or v_want > v_needed then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    -- an empty line is notionally complete by definition
    if v_empty and v_want <> v_needed then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    if not exists (
      select 1 from public.products p join public.product_sizes ps on ps.product_id = p.id
      where p.id = v_pid and p.active and p.company = 'KC' and ps.size_code = v_size
    ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_LINE'); end if;
    v_key := v_pid::text || ':' || v_size || ':' || v_empty::text;
    if v_key = any(v_seen) then return jsonb_build_object('ok', false, 'error_code', 'DUP_LINE'); end if;
    v_seen := array_append(v_seen, v_key);
  end loop;

  perform public._order_create_lock();

  -- 1. lines dropped from the payload. The key includes is_empty, or editing an
  --    order holding both variants would delete the wrong one.
  for v_gone in
    select id from public.order_lines
    where order_id = p_order
      and (product_id::text || ':' || size_code || ':' || is_empty::text) <> all(v_seen)
    order by product_id, size_code, is_empty
  loop
    perform public._return_line_allocation(v_gone.id, v_actor, 'correction');
    delete from public.order_lines where id = v_gone.id;
  end loop;

  -- 2. decreases (stocked lines only)
  for v_el in select value from jsonb_array_elements(p_lines) loop
    v_empty := coalesce((v_el->>'is_empty')::boolean, false);
    if v_empty then continue; end if;
    v_pid := (v_el->>'product_id')::uuid; v_size := v_el->>'size_code';
    v_want := (v_el->>'qty_allocated')::int;
    select id, qty_allocated into v_line_id, v_cur from public.order_lines
      where order_id = p_order and product_id = v_pid and size_code = v_size and is_empty = false;
    if v_line_id is not null and v_want < v_cur then
      v_give := v_cur - v_want;
      perform public._stock_advisory_lock(v_pid, v_size);
      insert into public.stock (product_id, size_code, quantity) values (v_pid, v_size, v_give)
        on conflict (product_id, size_code) do update set quantity = public.stock.quantity + v_give;
      perform public.log_stock_movement(v_pid, v_size, v_give, 'correction', p_order, v_actor);
      update public.order_lines set qty_allocated = v_want where id = v_line_id;
    end if;
  end loop;

  -- 3. inserts, needed updates, and increases
  for v_el in select value from jsonb_array_elements(p_lines) loop
    v_pid := (v_el->>'product_id')::uuid; v_size := v_el->>'size_code';
    v_needed := (v_el->>'qty_needed')::int; v_want := (v_el->>'qty_allocated')::int;
    v_empty := coalesce((v_el->>'is_empty')::boolean, false);
    select id, qty_allocated into v_line_id, v_cur from public.order_lines
      where order_id = p_order and product_id = v_pid and size_code = v_size and is_empty = v_empty;

    if v_empty then
      -- always complete, never stocked
      if v_line_id is null then
        insert into public.order_lines (order_id, product_id, size_code, qty_needed, qty_allocated, is_empty)
          values (p_order, v_pid, v_size, v_needed, v_needed, true);
      else
        update public.order_lines set qty_needed = v_needed, qty_allocated = v_needed where id = v_line_id;
      end if;
      continue;
    end if;

    if v_line_id is null then
      insert into public.order_lines (order_id, product_id, size_code, qty_needed, qty_allocated, is_empty)
        values (p_order, v_pid, v_size, v_needed, 0, false) returning id into v_line_id;
      v_cur := 0;
    else
      update public.order_lines set qty_needed = v_needed where id = v_line_id;
    end if;

    if v_want > v_cur then
      v_take := v_want - v_cur;
      perform public._stock_advisory_lock(v_pid, v_size);
      select coalesce((select quantity from public.stock s where s.product_id = v_pid and s.size_code = v_size), 0) into v_stock;
      if v_take > v_stock then
        v_short := v_short || jsonb_build_object(
          'product_name', (select name from public.products where id = v_pid),
          'size', v_size, 'requested', v_want, 'allocated', v_cur + v_stock);
        v_take := v_stock;
      end if;
      if v_take > 0 then
        update public.stock set quantity = quantity - v_take where product_id = v_pid and size_code = v_size;
        update public.order_lines set qty_allocated = v_cur + v_take where id = v_line_id;
        perform public.log_stock_movement(v_pid, v_size, -v_take, 'scan', p_order, v_actor);
      end if;
    end if;
  end loop;

  update public.orders
     set customer_name = v_customer,
         invoice_number = nullif(p_invoice, ''),
         notes = nullif(trim(coalesce(p_notes, '')), '')
   where id = p_order;

  return jsonb_build_object('ok', true, 'shortfalls', v_short);
end; $$;
