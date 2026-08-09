/** The size columns, in catalogue order — the same columns the warehouse sheet uses. */
export const MADE_SIZES = ['500ml', '750ml', '1L', '5L', '10L', '20L']

export type MadeRecord = { product_id: string; size_code: string; quantity: number }

/** `cells` is parallel to MADE_SIZES; null means nothing was made, so the cell renders blank. */
export type MadeRow = { product_id: string; product_name: string; cells: (number | null)[] }
export type MadeGrid = { sizes: string[]; rows: MadeRow[]; total: number }

/**
 * Builds the product × size matrix for one day.
 *
 * Every supplied product gets a row whether or not anything was made, matching the
 * sheet this replaces — a fixed layout is what makes days comparable at a glance.
 * Several runs of the same product+size sum into one cell, and both manual and
 * wrap-inferred records count: the question is what was made, not why.
 */
export function buildMadeGrid(products: { id: string; name: string }[], records: MadeRecord[]): MadeGrid {
  const sizeIndex = new Map(MADE_SIZES.map((s, i) => [s, i]))
  const rowByProduct = new Map<string, MadeRow>()

  const rows: MadeRow[] = products.map((p) => {
    const row: MadeRow = { product_id: p.id, product_name: p.name, cells: MADE_SIZES.map(() => null) }
    rowByProduct.set(p.id, row)
    return row
  })

  let total = 0
  for (const r of records) {
    const row = rowByProduct.get(r.product_id)
    if (!row) continue // a record for a product not in this list (inactive, or KH)
    const col = sizeIndex.get(r.size_code)
    if (col === undefined) continue // an unrecognised size code
    row.cells[col] = (row.cells[col] ?? 0) + r.quantity
    total += r.quantity
  }

  return { sizes: MADE_SIZES, rows, total }
}
