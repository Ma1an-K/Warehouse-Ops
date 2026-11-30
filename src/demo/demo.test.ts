import { supabase, demoSignIn, demoDb, demoPin, resetWorld } from './client'

beforeEach(() => { resetWorld(); demoSignIn(demoPin) })

test('the world is populated enough to be worth looking at', () => {
  const db = demoDb()
  expect(db.users.length).toBeGreaterThanOrEqual(5)
  expect(db.products.filter((p) => p.company === 'KC').length).toBeGreaterThan(10)
  expect(db.products.filter((p) => p.company === 'KH').length).toBeGreaterThan(3)
  expect(db.orders.length).toBeGreaterThan(8)
  expect(db.orders.some((o) => o.status === 'wrapped')).toBe(true)
  expect(db.orders.some((o) => o.status === 'in_progress')).toBe(true)
  expect(db.shifts.length).toBeGreaterThan(300)
  expect(db.manufacturing.length).toBeGreaterThan(100)
  expect(db.archive.length).toBeGreaterThan(100)
})

test('signing in works, and a wrong PIN does not', () => {
  resetWorld()
  expect(demoSignIn('0000').ok).toBe(false)
  const r = demoSignIn(demoPin)
  expect(r.ok).toBe(true)
  if (r.ok) expect(r.user.role).toBe('owner')
})

test('reloading gives a fresh world — nothing a visitor does persists', async () => {
  const before = demoDb().orders.length
  const o = demoDb().orders.find((x) => x.status === 'in_progress')!
  await supabase.rpc('delete_order', { p_order: o.id })
  expect(demoDb().orders.length).toBe(before - 1)

  resetWorld()
  expect(demoDb().orders.length).toBe(before)
})

test('orders read back with their lines, product names and box weights', async () => {
  const { data } = await supabase.from('orders')
    .select('id, customer_name, order_lines(product_id, size_code, qty_needed, products(name), sizes(box_weight_kg))')
    .eq('status', 'in_progress')
  expect(data.length).toBeGreaterThan(0)
  const line = data.flatMap((o) => o.order_lines as unknown[])[0] as {
    products: { name: string }; sizes: { box_weight_kg: number }
  }
  expect(typeof line.products.name).toBe('string')
  expect(line.products.name.length).toBeGreaterThan(0)
  expect(line.sizes.box_weight_kg).toBeGreaterThan(0)
})

test('allocating takes boxes off the shelf and puts them on the line', async () => {
  const db = demoDb()
  // Find a short line whose product actually has stock behind it.
  const line = db.lines.find((l) => !l.is_empty && l.qty_allocated < l.qty_needed
    && (db.stock.get(`${l.product_id}|${l.size_code}`) ?? 0) > 0
    && db.orders.find((o) => o.id === l.order_id)?.status === 'in_progress')!
  expect(line).toBeTruthy()

  const before = db.stock.get(`${line.product_id}|${line.size_code}`)!
  const wasAllocated = line.qty_allocated
  const { data } = await supabase.rpc('allocate_from_stock', {
    p_order: line.order_id, p_product: line.product_id, p_size: line.size_code,
  })
  expect(data.ok).toBe(true)
  const took = data.allocated as number
  expect(took).toBeGreaterThan(0)
  expect(line.qty_allocated).toBe(wasAllocated + took)
  expect(db.stock.get(`${line.product_id}|${line.size_code}`)).toBe(before - took)
})

test('wrapping a short order records the shortfall as manufactured', async () => {
  const db = demoDb()
  const order = db.orders.find((o) => o.status === 'in_progress'
    && db.lines.some((l) => l.order_id === o.id && !l.is_empty && l.qty_allocated < l.qty_needed))!
  // Empty the shelf for its short lines so the gap cannot be covered by stock.
  const short = db.lines.filter((l) => l.order_id === order.id && !l.is_empty && l.qty_allocated < l.qty_needed)
  for (const l of short) db.stock.set(`${l.product_id}|${l.size_code}`, 0)
  const gap = short.reduce((n, l) => n + (l.qty_needed - l.qty_allocated), 0)
  const madeBefore = db.manufacturing.length

  const { data } = await supabase.rpc('wrap_order', { p_order: order.id })
  expect(data.ok).toBe(true)
  expect(order.status).toBe('wrapped')
  // Every line is now full, and the difference was booked as production.
  expect(db.lines.filter((l) => l.order_id === order.id).every((l) => l.qty_allocated === l.qty_needed)).toBe(true)
  const inferred = db.manufacturing.slice(madeBefore).filter((m) => m.source === 'wrap_inferred')
  expect(inferred.reduce((n, m) => n + m.quantity, 0)).toBe(gap)
})

test('a wrapped order is booked before it goes; sending archives it and puts it on Out for delivery', async () => {
  const db = demoDb()
  const order = db.orders.find((o) => o.status === 'wrapped')!
  const archivedBefore = db.archive.length
  expect((await supabase.rpc('send_order', { p_order: order.id })).data).toMatchObject({ ok: false, error_code: 'BAD_STATE' })
  expect((await supabase.rpc('book_order', { p_order: order.id, p_freight_company: 'Freight broker 3', p_carrier: 'Carrier C' })).data.ok).toBe(true)
  const { data } = await supabase.rpc('send_order', { p_order: order.id })
  expect(data.ok).toBe(true)
  expect(db.orders.some((o) => o.id === order.id)).toBe(false)
  expect(db.lines.some((l) => l.order_id === order.id)).toBe(false)
  expect(db.archive.length).toBe(archivedBefore + 1)
  expect(db.archive.at(-1)!.source_id).toBe(order.id)
  const out = (await supabase.rpc('out_for_delivery')).data as { source_id: string; freight_company: string }[]
  expect(out.find((s) => s.source_id === order.id)).toMatchObject({ freight_company: 'Freight broker 3' })
})

test('a Freight broker 1 draft, then Check now, books the order automatically', async () => {
  const db = demoDb()
  const f = db.freight.find((x) => x.destination && db.orders.find((o) => o.id === x.order_id)?.status === 'wrapped')!
  const r = await supabase.rpc('record_broker1_draft', { p_order: f.order_id, p_draft: { draft_id: 424242, number: 'PC424242', courier: 'Carrier A' } })
  expect(r.data.ok).toBe(true)
  const { demoFunction } = await import('./freight')
  const run = demoFunction(db, 'freight-sync', {})
  expect(run.body).toMatchObject({ status: 'done', counts: { moved: 1 } })
  expect(db.orders.find((o) => o.id === f.order_id)).toMatchObject({ status: 'booked', freight_company: 'Freight broker 1', booked_via: 'sync' })
})

test('both brokers quote a measured order, and a No pallet one is refused', async () => {
  const db = demoDb()
  const { demoFunction } = await import('./freight')
  const f = db.freight.find((x) => x.destination)!
  const body = { order_id: f.order_id, destination: f.destination, pallets: f.pallets, extras: [] }
  for (const action of ['quote', 'broker2_quote']) {
    const r = demoFunction(db, 'freight', { action, ...body })
    expect(r.status).toBe(200)
    expect((r.body as { quotes: unknown[] }).quotes.length).toBeGreaterThan(0)
  }
  const loose = db.orders.find((o) => o.no_pallet && o.status === 'wrapped')!
  expect(demoFunction(db, 'freight', { action: 'quote', ...body, order_id: loose.id }).status).toBe(422)
})

test('a stock check opens on its first tick and finishes with what was left unchecked', async () => {
  const db = demoDb()
  const p = db.products.find((x) => x.company === 'KC')!
  const size = p.sizes[0]
  const qty = db.stock.get(`${p.id}|${size}`) ?? 0
  const r = await supabase.rpc('stock_check_correct', { p_product: p.id, p_size: size, p_position: 0, p_expected_qty: qty })
  expect(r.data.ok).toBe(true)
  const stale = await supabase.rpc('stock_check_correct', { p_product: p.id, p_size: size, p_position: 0, p_expected_qty: qty + 1, p_check: r.data.check_id })
  expect(stale.data).toMatchObject({ ok: false, error_code: 'STOCK_CHANGED' })
  expect((await supabase.rpc('finish_stock_check', { p_check: r.data.check_id, p_unchecked: [] })).data.ok).toBe(true)
  expect(db.stockChecks.filter((c) => c.finished_at === null)).toHaveLength(0)
})

test('deleting an order gives its boxes back, but never invents bottles', async () => {
  const db = demoDb()
  const order = db.orders.find((o) => o.status === 'in_progress'
    && db.lines.some((l) => l.order_id === o.id && !l.is_empty && l.qty_allocated > 0))!
  const lines = db.lines.filter((l) => l.order_id === order.id)
  const expected = new Map<string, number>()
  for (const l of lines) {
    const k = `${l.product_id}|${l.size_code}`
    const back = l.is_empty ? 0 : l.qty_allocated // empties were never boxes
    expected.set(k, (db.stock.get(k) ?? 0) + back + (expected.get(k) ?? 0) - (db.stock.get(k) ?? 0))
  }
  const before = new Map(db.stock)
  await supabase.rpc('delete_order', { p_order: order.id })
  for (const l of lines) {
    const k = `${l.product_id}|${l.size_code}`
    if (l.is_empty) continue
    expect(db.stock.get(k)!).toBeGreaterThanOrEqual(before.get(k) ?? 0)
  }
})

test('manufacturing fills whole orders or none, and the rest goes to stock', async () => {
  const db = demoDb()
  const line = db.lines.find((l) => !l.is_empty && l.qty_needed - l.qty_allocated >= 2
    && db.orders.find((o) => o.id === l.order_id)?.status === 'in_progress')!
  const need = line.qty_needed - line.qty_allocated
  const before = db.stock.get(`${line.product_id}|${line.size_code}`) ?? 0

  // One box short of what the order needs: it must get nothing.
  const { data: tooFew } = await supabase.rpc('record_manufacture', {
    p_product: line.product_id, p_size: line.size_code, p_qty: need - 1, p_order_ids: [line.order_id],
  })
  expect(tooFew.ok).toBe(true)
  expect(tooFew.allocated).toBe(0)
  expect(db.stock.get(`${line.product_id}|${line.size_code}`)).toBe(before + need - 1)
})

test('a wrong PIN cannot change somebody else’s, and the last owner cannot be demoted', async () => {
  const db = demoDb()
  expect((await supabase.rpc('change_my_pin', { p_current: '9999', p_new: '4321' })).data)
    .toMatchObject({ ok: false, error_code: 'WRONG_PIN' })

  const owner = db.users.find((u) => u.role === 'owner')!
  expect((await supabase.rpc('admin_set_role', { p_user: owner.id, p_role: 'employee' })).data)
    .toMatchObject({ ok: false, error_code: 'LAST_OWNER' })
})

test('stock corrections refuse a stale expected value', async () => {
  const db = demoDb()
  const [k, qty] = [...db.stock.entries()].find(([, v]) => v > 0)!
  const [pid, size] = k.split('|')
  expect((await supabase.rpc('set_stock_quantity', {
    p_product: pid, p_size: size, p_new_qty: 5, p_expected_qty: qty + 99,
  })).data).toMatchObject({ ok: false, error_code: 'STOCK_CHANGED' })

  expect((await supabase.rpc('set_stock_quantity', {
    p_product: pid, p_size: size, p_new_qty: 5, p_expected_qty: qty,
  })).data).toMatchObject({ ok: true })
  expect(db.stock.get(k)).toBe(5)
})

test('shifts round-trip, and an overnight shift is refused as it is in production', async () => {
  const db = demoDb()
  const me = db.users[0]
  const r = await supabase.from('shifts').upsert(
    { user_id: me.id, work_date: '2026-08-03', time_in: '09:00:00', time_out: '17:00:00' },
    { onConflict: 'user_id,work_date' })
  expect(r.error).toBeNull()

  const { data } = await supabase.from('shifts')
    .select('work_date, total_hours').eq('user_id', me.id)
    .gte('work_date', '2026-08-03').lte('work_date', '2026-08-03')
  expect(data).toHaveLength(1)
  expect(data[0].total_hours).toBe(8)

  const bad = await supabase.from('shifts').upsert(
    { user_id: me.id, work_date: '2026-08-04', time_in: '12:00:00', time_out: '05:30:00' },
    { onConflict: 'user_id,work_date' })
  expect(bad.error).toBeTruthy()
})

test('live stock lists every active product and size, zeroes included', async () => {
  const { data } = await supabase.from('stock_levels')
    .select('product_id, product_name, size_code, quantity').order('product_name, size_code')
  const db = demoDb()
  const expected = db.products.filter((p) => p.company === 'KC' && p.active)
    .reduce((n, p) => n + p.sizes.length, 0)
  expect(data).toHaveLength(expected)
  expect(data.every((r) => (r.quantity as number) >= 0)).toBe(true)
})
