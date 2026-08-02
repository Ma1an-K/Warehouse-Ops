insert into public.sizes (code, pack_size, box_weight_kg, sort_order) values
  ('500ml', 9, 5, 1),
  ('750ml', 9, 7, 2),
  ('1L',    9, 9, 3),
  ('5L',    3, 15, 4),
  ('10L',   1, 10, 5),
  ('20L',   1, 20, 6)
on conflict (code) do nothing;
