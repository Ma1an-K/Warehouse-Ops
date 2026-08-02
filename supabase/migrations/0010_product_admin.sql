-- Internal helpers: box count / active-order count for a product (optionally a single size).
create function public._stock_boxes(p_id uuid, p_size text) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantity), 0)::int from public.stock
  where product_id = p_id and (p_size is null or size_code = p_size);
$$;

create function public._active_orders(p_id uuid, p_size text) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct o.id)::int
  from public.order_lines ol join public.orders o on o.id = ol.order_id
  where ol.product_id = p_id and (p_size is null or ol.size_code = p_size)
    and o.status in ('in_progress', 'wrapped');
$$;

revoke execute on function public._stock_boxes(uuid, text) from public;
revoke execute on function public._active_orders(uuid, text) from public;

create function public.admin_create_product(
  p_name text, p_company public.company, p_colour_hex text, p_sizes text[]
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text := trim(coalesce(p_name, '')); v_id uuid; v_size text;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  if v_name = '' then return jsonb_build_object('ok', false, 'error_code', 'NAME_REQUIRED'); end if;
  if exists (select 1 from public.products where active and company = p_company and lower(name) = lower(v_name))
    then return jsonb_build_object('ok', false, 'error_code', 'NAME_TAKEN'); end if;
  if p_colour_hex is not null and p_colour_hex <> '' and p_colour_hex !~ '^#[0-9A-Fa-f]{6}$'
    then return jsonb_build_object('ok', false, 'error_code', 'BAD_COLOUR'); end if;
  if p_company = 'EW' then
    if p_sizes is null or array_length(p_sizes, 1) is null
      then return jsonb_build_object('ok', false, 'error_code', 'SIZES_REQUIRED'); end if;
    if exists (select 1 from unnest(p_sizes) s where s not in (select code from public.sizes))
      then return jsonb_build_object('ok', false, 'error_code', 'BAD_SIZE'); end if;
  end if;
  insert into public.products (name, company, colour_hex)
    values (v_name, p_company, nullif(p_colour_hex, '')) returning id into v_id;
  if p_company = 'EW' then
    foreach v_size in array p_sizes loop
      insert into public.product_sizes (product_id, size_code) values (v_id, v_size) on conflict do nothing;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'detail', v_id::text);
end; $$;

create function public.admin_update_product(
  p_id uuid, p_name text, p_colour_hex text, p_add_sizes text[], p_remove_sizes text[]
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_company public.company;
  v_size text;
  v_final_count int;
  v_boxes int;
  v_ord int;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  select company into v_company from public.products where id = p_id and active;
  if v_company is null then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;

  -- Validate everything BEFORE mutating, so a failure never leaves partial changes.
  if p_name is not null then
    if v_name = '' then return jsonb_build_object('ok', false, 'error_code', 'NAME_REQUIRED'); end if;
    if exists (select 1 from public.products where active and company = v_company and lower(name) = lower(v_name) and id <> p_id)
      then return jsonb_build_object('ok', false, 'error_code', 'NAME_TAKEN'); end if;
  end if;
  if p_colour_hex is not null and p_colour_hex <> '' and p_colour_hex !~ '^#[0-9A-Fa-f]{6}$'
    then return jsonb_build_object('ok', false, 'error_code', 'BAD_COLOUR'); end if;
  if p_add_sizes is not null and array_length(p_add_sizes, 1) is not null then
    if v_company = 'EM' then return jsonb_build_object('ok', false, 'error_code', 'EM_HAS_NO_SIZES'); end if;
    if exists (select 1 from unnest(p_add_sizes) s where s not in (select code from public.sizes))
      then return jsonb_build_object('ok', false, 'error_code', 'BAD_SIZE'); end if;
  end if;
  if p_remove_sizes is not null and array_length(p_remove_sizes, 1) is not null then
    foreach v_size in array p_remove_sizes loop
      v_boxes := public._stock_boxes(p_id, v_size);
      v_ord := public._active_orders(p_id, v_size);
      if v_boxes > 0 or v_ord > 0 then
        return jsonb_build_object('ok', false, 'error_code', 'SIZE_IN_USE',
          'detail', v_size || ' — ' || v_boxes || ' boxes in stock, ' || v_ord || ' active orders');
      end if;
    end loop;
  end if;
  if v_company = 'EW' then
    select count(*) into v_final_count from (
      select size_code from public.product_sizes where product_id = p_id
      union select unnest(coalesce(p_add_sizes, '{}'::text[]))
      except select unnest(coalesce(p_remove_sizes, '{}'::text[]))
    ) s;
    if v_final_count = 0 then return jsonb_build_object('ok', false, 'error_code', 'SIZES_REQUIRED'); end if;
  end if;

  -- Apply mutations.
  if p_name is not null then update public.products set name = v_name where id = p_id; end if;
  if p_colour_hex is not null then update public.products set colour_hex = nullif(p_colour_hex, '') where id = p_id; end if;
  if p_add_sizes is not null then
    foreach v_size in array p_add_sizes loop
      insert into public.product_sizes (product_id, size_code) values (p_id, v_size) on conflict do nothing;
    end loop;
  end if;
  if p_remove_sizes is not null then
    foreach v_size in array p_remove_sizes loop
      delete from public.product_sizes where product_id = p_id and size_code = v_size;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create function public.admin_delete_product(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_boxes int; v_orders int;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN'); end if;
  if not exists (select 1 from public.products where id = p_id and active)
    then return jsonb_build_object('ok', false, 'error_code', 'NOT_FOUND'); end if;
  v_boxes := public._stock_boxes(p_id, null);
  v_orders := public._active_orders(p_id, null);
  if v_boxes > 0 or v_orders > 0 then
    return jsonb_build_object('ok', false, 'error_code', 'PRODUCT_IN_USE',
      'detail', v_boxes || ' boxes in stock, ' || v_orders || ' active orders');
  end if;
  update public.products set active = false where id = p_id;
  return jsonb_build_object('ok', true);
end; $$;
