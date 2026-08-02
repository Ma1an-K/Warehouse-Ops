-- Empty-bottle order lines. Any catalogue product can be ordered as empty bottles:
-- qty_needed then counts BOTTLES, not boxes. Empties are never held in live stock
-- and never manufactured, so they are written already fully allocated.
--
-- NOTE ON BOX CONSERVATION: the invariant `stock + sum(allocated) = total boxes`
-- holds only over stocked goods. Empty lines are allocated but were never boxes,
-- so any conservation check must exclude `is_empty` rows.
alter table public.order_lines add column is_empty boolean not null default false;

-- Line identity must include is_empty: one order can legitimately hold both
-- "Toilet Bowl Gel 750ml" (boxes) and "Toilet Bowl Gel 750ml Empty" (bottles).
alter table public.order_lines drop constraint order_lines_order_id_product_id_size_code_key;
alter table public.order_lines add constraint order_lines_line_uniq
  unique (order_id, product_id, size_code, is_empty);

-- An empty line's allocation is notional — those bottles never came from stock.
-- Returning it would inject phantom bottles into live stock AS BOXES, inventing
-- inventory that never existed. Skip empties entirely.
create or replace function public._return_line_allocation(p_line uuid, p_actor uuid, p_reason public.movement_reason)
returns void language plpgsql security definer set search_path = public as $$
declare v_pid uuid; v_size text; v_alloc int; v_order uuid; v_empty boolean;
begin
  select product_id, size_code, qty_allocated, order_id, is_empty
    into v_pid, v_size, v_alloc, v_order, v_empty
    from public.order_lines where id = p_line;
  if v_empty then return; end if;
  if v_alloc is null or v_alloc <= 0 then return; end if;
  perform public._stock_advisory_lock(v_pid, v_size);
  insert into public.stock (product_id, size_code, quantity) values (v_pid, v_size, v_alloc)
    on conflict (product_id, size_code) do update set quantity = public.stock.quantity + v_alloc;
  perform public.log_stock_movement(v_pid, v_size, v_alloc, p_reason, v_order, p_actor);
  update public.order_lines set qty_allocated = 0 where id = p_line;
end; $$;
