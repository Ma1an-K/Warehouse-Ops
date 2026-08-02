-- Record WHO manufactured a batch.
--
-- Not displayed on the Made page (a product x size matrix has no room for it, and
-- the question that page answers is what was made, not by whom). It is added now
-- because it cannot be reconstructed later: any row written before this column
-- existed is blank forever. `on delete set null` matches stock_movements.actor, so
-- removing a user never destroys a manufacturing record.
alter table public.manufacturing_records
  add column actor uuid references public.users(id) on delete set null;

-- Both writers already resolve an actor for their stock movements, so filling the
-- column is one extra value on each insert. Bodies are otherwise unchanged.

create or replace function public.record_manufacture(
  p_product uuid, p_size text, p_qty int, p_order_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid;
  v_ids uuid[] := coalesce(p_order_ids, '{}'::uuid[]);
  v_n int := coalesce(array_length(v_ids, 1), 0);
  v_budget int; v_allocated int := 0;
  v_id uuid; v_status public.order_status; v_cust text; v_inv text;
  v_line_id uuid; v_needed int; v_alloc int; v_short int;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  -- cheap validation before taking any lock
  if p_qty is null or p_qty <= 0 then return jsonb_build_object('ok', false, 'error_code', 'BAD_QTY'); end if;
  if not exists (
    select 1 from public.products p join public.product_sizes ps on ps.product_id = p.id
    where p.id = p_product and p.active and p.company = 'EW' and ps.size_code = p_size
  ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_PRODUCT'); end if;
  if v_n <> (select count(distinct x) from unnest(v_ids) x) then
    return jsonb_build_object('ok', false, 'error_code', 'DUP_ORDER');
  end if;

  perform public._order_create_lock();

  -- PASS 1 — validate every selected order. No writes.
  v_budget := p_qty;
  foreach v_id in array v_ids loop
    select o.status, o.customer_name, o.invoice_number
      into v_status, v_cust, v_inv
      from public.orders o where o.id = v_id for update;
    if v_status is null then return public._stale_plan(v_id, null, null, 'not_in_progress'); end if;
    if v_status <> 'in_progress' then return public._stale_plan(v_id, v_cust, v_inv, 'not_in_progress'); end if;

    select ol.id, ol.qty_needed, ol.qty_allocated
      into v_line_id, v_needed, v_alloc
      from public.order_lines ol
      where ol.order_id = v_id and ol.product_id = p_product and ol.size_code = p_size
      for update;
    if v_line_id is null then return public._stale_plan(v_id, v_cust, v_inv, 'no_line'); end if;

    v_short := v_needed - v_alloc;
    if v_short <= 0 then return public._stale_plan(v_id, v_cust, v_inv, 'already_full'); end if;
    if v_short > v_budget then return public._stale_plan(v_id, v_cust, v_inv, 'qty_changed'); end if;
    v_budget := v_budget - v_short;
  end loop;

  -- PASS 2 — apply. Rows are locked from pass 1, so these values cannot have moved.
  foreach v_id in array v_ids loop
    update public.order_lines
       set qty_allocated = qty_needed
     where order_id = v_id and product_id = p_product and size_code = p_size;
  end loop;
  v_allocated := p_qty - v_budget;

  -- leftover goes to live stock (made-and-consumed boxes log no movement)
  if v_budget > 0 then
    perform public._stock_advisory_lock(p_product, p_size);
    insert into public.stock (product_id, size_code, quantity)
      values (p_product, p_size, v_budget)
      on conflict (product_id, size_code)
      do update set quantity = public.stock.quantity + v_budget;
    perform public.log_stock_movement(p_product, p_size, v_budget, 'manufacture', null, v_actor);
  end if;

  -- audit the FULL run, not just the leftover
  insert into public.manufacturing_records (company, made_on, product_id, size_code, quantity, source, actor)
    values ('EW', (now() at time zone 'Australia/Melbourne')::date, p_product, p_size, p_qty, 'manual', v_actor);

  return jsonb_build_object('ok', true, 'allocated', v_allocated, 'to_stock', v_budget);
end; $$;


create or replace function public.wrap_order(p_order uuid) returns jsonb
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
      insert into public.manufacturing_records (company, made_on, product_id, size_code, quantity, source, actor)
        values ('EW', (now() at time zone 'Australia/Melbourne')::date, v_line.product_id, v_line.size_code, v_short, 'wrap_inferred', v_actor);
      update public.order_lines set qty_allocated = qty_needed where id = v_line.id;
    end if;
  end loop;

  update public.orders set status = 'wrapped', wrapped_at = now() where id = p_order;
  return jsonb_build_object('ok', true);
end; $$;
