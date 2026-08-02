import { useProducts } from './products'

/**
 * Every product carries the colour of its bottle label. Using it as an
 * identifying stripe is the one place colour is spent in this interface, so a
 * list of products reads like a shelf rather than a spreadsheet.
 *
 * Read from the catalogue rather than added to stock_levels — no migration, and
 * the colour belongs to the product, not to a stock level.
 */
export function useProductColours(): (productId: string) => string | null {
  const { data } = useProducts('EW')
  const byId = new Map((data ?? []).map((p) => [p.id, p.colour_hex]))
  return (productId: string) => byId.get(productId) ?? null
}
