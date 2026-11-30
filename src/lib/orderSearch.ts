/**
 * Does an order answer to what was typed in the Orders search box?
 *
 * Case-insensitive substring on the customer's name or the invoice number. A
 * leading "#" is dropped because that is how the card prints an invoice, and
 * people type what they see. Blank matches everything: the box is a filter,
 * not a gate.
 */
export function matchesOrder(
  order: { customer_name: string; invoice_number: string | null },
  query: string,
): boolean {
  const q = query.trim().replace(/^#/, '').toLowerCase()
  if (!q) return true
  return order.customer_name.toLowerCase().includes(q)
    || (order.invoice_number ?? '').toLowerCase().includes(q)
}
