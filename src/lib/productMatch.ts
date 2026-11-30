/**
 * Resolves a scanned product name to a catalogue product id, or '' when nothing
 * matches confidently.
 *
 * Exact match wins first and is never overridden. Fuzzy matching runs only when
 * no catalogue name matches exactly, because the scanner's knowledge base and the
 * app catalogue drift: a real scan returned "Neutral Floor Cleaner" (the Kestrel
 * Home wording) for the Kestrel Clean product "Neutral Floor Wash".
 */

/** Lowercase, punctuation to spaces, single-spaced. `Oven & Grill` → `oven cooktop`. */
const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const tokens = (s: string) => normalise(s).split(' ').filter(Boolean)

const containsAll = (haystack: Set<string>, needles: string[]) => needles.every((t) => haystack.has(t))

export function matchProduct(scanned: string, products: { id: string; name: string }[]): string {
  const target = normalise(scanned)
  if (!target) return ''

  const exact = products.find((p) => normalise(p.name) === target)
  if (exact) return exact.id

  const scannedTokens = tokens(scanned)
  const scannedSet = new Set(scannedTokens)

  type Candidate = { id: string; shared: number }
  const candidates: Candidate[] = []

  for (const p of products) {
    const productTokens = tokens(p.name)
    if (productTokens.length === 0) continue
    const productSet = new Set(productTokens)

    // Either the scanned name is a more specific version of the catalogue name,
    // or it is a shorter form of it. The two-token floor on the shorter form
    // stops a bare "floor" matching half the catalogue.
    const scannedIsMoreSpecific = containsAll(scannedSet, productTokens)
    const scannedIsShorterForm = scannedTokens.length >= 2 && containsAll(productSet, scannedTokens)
    if (!scannedIsMoreSpecific && !scannedIsShorterForm) continue

    candidates.push({ id: p.id, shared: productTokens.filter((t) => scannedSet.has(t)).length })
  }

  if (candidates.length === 0) return ''

  const best = Math.max(...candidates.map((c) => c.shared))
  const winners = candidates.filter((c) => c.shared === best)
  // An ambiguous guess is worse than admitting defeat — especially since fuzzy
  // matches are pre-selected without a warning.
  if (winners.length !== 1) return ''
  return winners[0].id
}

/**
 * Some clients get their own version of a standard product, but the scanner's
 * knowledge base resolves their invoice wording to the standard name — its alias
 * list even files "Redgum Hard Surface Cleaner" under Heavy Duty Solvent. n8n renames
 * Neutral Floor Wash → Redgum Floor for Redgum and nothing else, so the app does the whole
 * mapping here, before matching. Keyed on a word in the client name, as n8n is.
 */
const CLIENT_PRODUCTS: { client: string; names: Record<string, string> }[] = [
  { client: 'redgum', names: { 'heavy duty solvent': 'Hard Surface Redgum', 'neutral floor wash': 'Redgum Floor' } },
]

export function clientProductName(client: string, scanned: string): string {
  const clientTokens = new Set(tokens(client))
  const rule = CLIENT_PRODUCTS.find((r) => clientTokens.has(r.client))
  return rule?.names[normalise(scanned)] ?? scanned
}
