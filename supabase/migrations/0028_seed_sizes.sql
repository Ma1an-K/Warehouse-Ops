-- The six sizes are reference data, not sample data: product_sizes has a foreign
-- key to them, so a database without these rows cannot hold a single product.
--
-- They lived only in supabase/seed.sql, which `supabase db reset` runs and
-- `supabase db push` does not — so a fresh hosted project came up unusable and
-- seeding the catalogue failed on a foreign key. Reference data belongs in a
-- migration. Idempotent, so it is a no-op on any database that already has them.
insert into public.sizes (code, pack_size, box_weight_kg, sort_order) values
  ('500ml', 9, 5, 1),
  ('750ml', 9, 7, 2),
  ('1L',    9, 9, 3),
  ('5L',    3, 15, 4),
  ('10L',   1, 10, 5),
  ('20L',   1, 20, 6)
on conflict (code) do nothing;
