import type { StockRow } from './stock'

export type ShelfSection = { heading: string; rows: { name: string; size: string }[] }

/** The big sizes share one run of shelf, so one order serves 5L, 10L and 20L. */
const DRUMS = [
  'Neutral Floor Wash', 'Carpet Extraction', 'Odour Neutraliser', 'Toilet Bowl Gel', 'Urinal Blocks Fluid',
  'Citrus Degreaser', 'Grease Trap Wash', 'Drain Digester', 'Oven & Grill', 'Multi-Purpose Base', 'Heavy Duty Solvent',
  'Glass & Mirror', 'Hard Surface Primer', 'Washroom Descaler', 'Bin & Chute Wash',
]
const inSize = (size: string, names: string[]) => names.map((name) => ({ name, size }))

/**
 * The stock check, in the order the shelves are walked. Hand-picked: this is
 * not the catalogue. Descaler, Sanitiser Concentrate and Stainless Polish are left off
 * in every size, as are Bin & Chute Wash 750ml and Oven & Grill 1L, and a new
 * product is not checked until it is added here.
 */
export const SHELF_LIST: ShelfSection[] = [
  { heading: '5L', rows: inSize('5L', DRUMS) },
  { heading: '750ml', rows: inSize('750ml', [
    'Washroom Descaler', 'Toilet Bowl Gel', 'Multi-Purpose Base', 'Glass & Mirror', 'Hard Surface Primer',
    'Urinal Blocks Fluid', 'Odour Neutraliser', 'Carpet Extraction', 'Citrus Degreaser',
  ]) },
  { heading: '1L', rows: [
    ...inSize('1L', ['Neutral Floor Wash', 'Carpet Extraction', 'Heavy Duty Solvent', 'Drain Digester', 'Grease Trap Wash']),
    { name: 'Oven & Grill', size: '500ml' },
  ] },
  { heading: '10L', rows: inSize('10L', DRUMS) },
  { heading: '20L', rows: inSize('20L', DRUMS) },
  { heading: 'Redgum', rows: inSize('5L', ['Redgum Floor', 'Hard Surface Redgum']) },
]

export type ShelfRow = { position: number; heading: string; name: string; size: string; stock: StockRow }

/**
 * The list laid over what is actually in stock. A listed product the catalogue
 * no longer has is reported in `missing` rather than dropped, and its position
 * is not reused, so a row keeps its number whatever else comes or goes.
 */
export function resolveShelfList(stock: StockRow[]): {
  sections: { heading: string; rows: ShelfRow[] }[]
  total: number
  missing: { name: string; size: string }[]
} {
  const byKey = new Map(stock.map((s) => [`${s.product_name}|${s.size_code}`, s]))
  const missing: { name: string; size: string }[] = []
  let position = 0
  let total = 0
  const sections = SHELF_LIST.map((section) => {
    const rows: ShelfRow[] = []
    for (const r of section.rows) {
      const found = byKey.get(`${r.name}|${r.size}`)
      if (found) { rows.push({ position, heading: section.heading, name: r.name, size: r.size, stock: found }); total++ }
      else missing.push({ name: r.name, size: r.size })
      position++
    }
    return { heading: section.heading, rows }
  })
  return { sections, total, missing }
}
