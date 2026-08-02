/**
 * The colour of an allocated/needed figure, so every screen says the same thing
 * with the same colour: green is done, amber still wants boxes.
 *
 * Empty-bottle lines are complete by definition and are never chased, so they
 * stay neutral rather than claiming a win.
 */
export function qtyClass(allocated: number, needed: number, isEmpty = false): string {
  if (isEmpty) return 'qty-empty'
  return allocated >= needed ? 'qty-full' : 'qty-short'
}
