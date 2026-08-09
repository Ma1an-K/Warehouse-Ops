-- Kestrel Home manufacturing.
--
-- Deliberately its own RPC rather than an extension of record_manufacture: that
-- function is entangled with live stock, whole-order filling and the global order
-- lock, none of which exist for Kestrel Home. KH has no stock to conserve and no
-- orders to fill, so this is a single-row insert with no locking at all.
--
-- KH products carry no sizes, so size_code is null — the column has always allowed it.
create function public.record_kh_manufacture(p_product uuid, p_qty int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_actor uuid;
begin
  if not public.is_app_user() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select id into v_actor from public.users where auth_user_id = auth.uid();
  if v_actor is null then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;

  if p_qty is null or p_qty <= 0 then return jsonb_build_object('ok', false, 'error_code', 'BAD_QTY'); end if;
  if not exists (
    select 1 from public.products p where p.id = p_product and p.active and p.company = 'KH'
  ) then return jsonb_build_object('ok', false, 'error_code', 'BAD_PRODUCT'); end if;

  insert into public.manufacturing_records (company, made_on, product_id, size_code, quantity, source, actor)
    values ('KH', (now() at time zone 'Australia/Melbourne')::date, p_product, null, p_qty, 'manual', v_actor);

  return jsonb_build_object('ok', true);
end; $$;

revoke execute on function public.record_kh_manufacture(uuid, int) from public;
grant execute on function public.record_kh_manufacture(uuid, int) to authenticated;
