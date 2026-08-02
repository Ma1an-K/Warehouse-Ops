-- Make stock_movements a true immutable audit log.
--
-- Previously stock_movements.order_id was `references orders(id) on delete set null`,
-- so deleting an order NULLed the order_id on its freshly-written 'delete' movements —
-- erasing the attribution of the very event (order deletion → boxes returned) we most
-- want to keep. We drop the FK entirely and keep order_id as a plain uuid: audit rows
-- now persist with their order reference intact after the order is deleted. A
-- `reason='delete'` movement with a retained order_id + actor + delta IS the record
-- that that order was deleted, by whom, and how many boxes were returned.
do $$
declare v_conname text;
begin
  select conname into v_conname
  from pg_constraint
  where conrelid = 'public.stock_movements'::regclass
    and contype = 'f'
    and conkey = array[(select attnum from pg_attribute
                        where attrelid = 'public.stock_movements'::regclass and attname = 'order_id')];
  if v_conname is not null then
    execute format('alter table public.stock_movements drop constraint %I', v_conname);
  end if;
end $$;

comment on column public.stock_movements.order_id is
  'Order this movement relates to. No FK by design: audit rows persist with this id '
  'after the order is deleted (a reason=delete movement is the deletion record).';
