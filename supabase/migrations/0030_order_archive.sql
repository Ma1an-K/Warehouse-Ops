-- Orders that have been and gone. Kept for analysis only — nothing in the app
-- reads these, and nothing should: the Orders page is a list of work waiting on
-- the floor, and seven hundred finished orders would bury it.
--
-- Deliberately NOT public.orders with a 'completed' status. That table is the
-- working set, and every RPC, realtime subscription and count over it would
-- have to learn to exclude the archive. A separate table cannot be got wrong.
--
-- It also does not use foreign keys the way the live tables do. An archive is a
-- record of what was written down at the time, so each line keeps the product
-- name and size exactly as the invoice had them — including sizes this
-- catalogue has no row for ("4L", "N/A - Size not specified on invoice"). The
-- product_id is filled in where the name matches, and left null where it does
-- not, so counting by product is still possible without the text being edited
-- to fit.
create table public.order_archive (
  id             uuid primary key default gen_random_uuid(),
  -- The exporting system's own id. Unique, so re-running the import updates
  -- rather than duplicates.
  source_id      text not null unique,
  customer_name  text not null,
  invoice_number text,
  notes          text,
  -- The source records a day, not a moment, so this is a date.
  ordered_on     date not null,
  imported_at    timestamptz not null default now()
);

create index order_archive_ordered_on_idx on public.order_archive(ordered_on);
create index order_archive_customer_idx on public.order_archive(customer_name);

create table public.order_archive_lines (
  id            uuid primary key default gen_random_uuid(),
  archive_id    uuid not null references public.order_archive(id) on delete cascade,
  -- Null when the name on the invoice matches nothing in this catalogue.
  product_id    uuid references public.products(id) on delete set null,
  product_name  text not null,
  size_code     text,
  qty_needed    int not null check (qty_needed > 0),
  qty_allocated int not null default 0 check (qty_allocated >= 0),
  is_empty      boolean not null default false
);

create index order_archive_lines_archive_idx on public.order_archive_lines(archive_id);
create index order_archive_lines_product_idx on public.order_archive_lines(product_id);

-- Readable by any signed-in user so a report can be built on it later, writable
-- only by the importer. No screen shows it today.
alter table public.order_archive enable row level security;
alter table public.order_archive_lines enable row level security;

create policy read_auth on public.order_archive for select to authenticated using (public.is_app_user());
create policy read_auth on public.order_archive_lines for select to authenticated using (public.is_app_user());

grant select on public.order_archive to authenticated;
grant select on public.order_archive_lines to authenticated;
grant select, insert, update, delete on public.order_archive to service_role;
grant select, insert, update, delete on public.order_archive_lines to service_role;
