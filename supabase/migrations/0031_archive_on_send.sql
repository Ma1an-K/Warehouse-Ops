-- Sending an order out moves it to the archive.
--
-- Until now `send_order` set status = 'completed' and left the row in
-- public.orders, where nothing ever read it again — no screen queries that
-- status. So completed orders accumulated in the working set forever, and
-- counting boxes across orders + order_archive would count a sent order twice.
-- Moving it settles both: public.orders holds exactly the work on the floor,
-- and every finished order is in one place.
--
-- Nothing is lost by moving. There is no un-send: delete_order already refuses
-- a completed order and unwrap_order only accepts a wrapped one, so once sent,
-- the row was frozen anyway.
--
-- stock_movements keeps pointing at the order. Its order_id stopped being a
-- foreign key in 0014 precisely so the audit trail survives the row.

-- When the order went out, as distinct from the day it was ordered. Null for
-- the legacy import, which recorded only a date.
alter table public.order_archive add column sent_at timestamptz;

-- Where the row came from. The legacy importer needs to know which archived
-- orders this app wrote, so a re-import does not add a second copy of one it
-- already has under the old system's id.
alter table public.order_archive add column origin text not null default 'legacy'
  check (origin in ('legacy', 'app'));

-- INTERNAL: copies an order and its lines into the archive. Does not authorize;
-- call only from an RPC that already has. Revoked from public.
create function public._archive_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_archive uuid;
begin
  insert into public.order_archive (source_id, customer_name, invoice_number, notes, ordered_on, sent_at, origin)
  select o.id::text, o.customer_name, o.invoice_number, o.notes,
         (o.created_at at time zone 'Australia/Melbourne')::date,
         coalesce(o.sent_at, now()), 'app'
    from public.orders o where o.id = p_order
  -- Re-archiving the same order refreshes it rather than failing. The unique
  -- source_id makes that safe.
  on conflict (source_id) do update
    set customer_name = excluded.customer_name, invoice_number = excluded.invoice_number,
        notes = excluded.notes, ordered_on = excluded.ordered_on, sent_at = excluded.sent_at
  returning id into v_archive;

  delete from public.order_archive_lines where archive_id = v_archive;

  insert into public.order_archive_lines
    (archive_id, product_id, product_name, size_code, qty_needed, qty_allocated, is_empty)
  select v_archive, ol.product_id, p.name, ol.size_code, ol.qty_needed, ol.qty_allocated, ol.is_empty
    from public.order_lines ol join public.products p on p.id = ol.product_id
   where ol.order_id = p_order;
end; $$;
revoke execute on function public._archive_order(uuid) from public;

create or replace function public.send_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_status public.order_status;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select status into v_status from public.orders where id = p_order;
  if v_status is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  if v_status <> 'wrapped' then return jsonb_build_object('ok', false, 'error_code', 'BAD_STATE'); end if;

  -- Stamp sent_at first so the archive records the real moment, then move it.
  update public.orders set status = 'completed', sent_at = now() where id = p_order;
  perform public._archive_order(p_order);
  delete from public.orders where id = p_order;  -- order_lines cascade

  return jsonb_build_object('ok', true);
end; $$;

-- Orders sent before this migration are sitting in public.orders as 'completed'
-- with nothing reading them. Move them across on the same terms.
do $$
declare v_id uuid;
begin
  for v_id in select id from public.orders where status = 'completed' order by created_at loop
    perform public._archive_order(v_id);
    delete from public.orders where id = v_id;
  end loop;
end $$;
