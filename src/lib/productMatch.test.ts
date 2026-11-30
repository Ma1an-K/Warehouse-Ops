import { matchProduct, clientProductName } from './productMatch'

// Shaped like the real catalogue — overlapping names, one product whose name
// contains another's — so the drift the scanner produces is actually exercised.
const CATALOGUE = [
  { id: 'p1', name: 'Citrus Degreaser' },
  { id: 'p2', name: 'Glass & Mirror' },
  { id: 'p3', name: 'Grease Trap Wash' },
  { id: 'p4', name: 'Heavy Duty Solvent' },
  { id: 'p5', name: 'Multi-Purpose Base' },
  { id: 'p6', name: 'Neutral Floor Wash' },
  { id: 'p7', name: 'Oven & Grill' },
  { id: 'p8', name: 'Stainless Polish' },
  { id: 'p9', name: 'Odour Neutraliser Spray' },
  { id: 'p10', name: 'Urinal Blocks Fluid' },
  { id: 'p11', name: 'Ridgeway Citrus Degreaser SC' },
]
const id = (name: string) => matchProduct(name, CATALOGUE)

test('exact names match, including ones needing normalisation', () => {
  expect(id('Heavy Duty Solvent')).toBe('p4')
  expect(id('Multi-Purpose Base')).toBe('p5')
  expect(id('Oven & Grill')).toBe('p7')
  expect(id('Odour Neutraliser Spray')).toBe('p9')
  expect(id('Urinal Blocks Fluid')).toBe('p10')
  expect(id("Ridgeway Citrus Degreaser SC")).toBe('p11')
})

test('an exact match always wins over any fuzzy candidate', () => {
  // "Citrus Degreaser" is contained in "Ridgeway Citrus Degreaser SC", but the exact row must win
  expect(id('Citrus Degreaser')).toBe('p1')
})

test('matching ignores case and extra whitespace', () => {
  expect(id('  heavy   DUTY   solvent ')).toBe('p4')
  expect(id('OVEN  &  GRILL')).toBe('p7')
  // spelling out "&" still resolves: the catalogue tokens are contained in the scan
  expect(id('oven and grill')).toBe('p7')
})

test('a longer scanned name resolves to the catalogue product it contains', () => {
  // the case that prompted this: the scanner returns the sister company's wording
  expect(id('Neutral Floor Wash Cleaner')).toBe('p6')
  expect(id('Heavy Duty Solvent Outdoor Cleaner')).toBe('p4')
  expect(id('Urinal Blocks Fluid Concentrate 5L')).toBe('p10')
})

test('a shorter scanned name resolves when it is unambiguous and has two tokens', () => {
  expect(id('Odour Neutraliser')).toBe('p9') // subset of "odour neutraliser spray"
})

test('a single vague token does not match anything', () => {
  expect(id('Cleaner')).toBe('')
  expect(id('Floor')).toBe('')
  expect(id('Purpose')).toBe('')
})

test('names sharing only some tokens do not match', () => {
  expect(id('Glass Cleaner')).toBe('') // neither contains the other
  expect(id('Toilet Bowl Gel XL')).toBe('') // nothing like it in the catalogue
})

test('an ambiguous tie refuses to guess', () => {
  const tied = [
    { id: 'a', name: 'Floor Cleaner' },
    { id: 'b', name: 'Cleaner Floor' },
  ]
  // both share the same two tokens with the scanned name — no basis to choose
  expect(matchProduct('Cleaner Floor Extra', tied)).toBe('')
})

test('an empty or unknown name yields no match', () => {
  expect(id('')).toBe('')
  expect(id('   ')).toBe('')
  expect(matchProduct('Heavy Duty Solvent', [])).toBe('')
})

test('Redgum orders map the scanner\'s generic names to the Redgum products', () => {
  expect(clientProductName('Redgum Facility Services Pty Ltd', 'Heavy Duty Solvent')).toBe('Hard Surface Redgum')
  expect(clientProductName('Redgum Facility Services Pty Ltd', 'Neutral Floor Wash')).toBe('Redgum Floor')
  expect(clientProductName('redgum facility services', 'heavy  duty  solvent')).toBe('Hard Surface Redgum')
  expect(clientProductName('Redgum Facility Services Pty Ltd', 'Toilet Bowl Gel')).toBe('Toilet Bowl Gel')
})

test('other clients keep the scanned name', () => {
  expect(clientProductName('Fitzroy Trade Supplies', 'Heavy Duty Solvent')).toBe('Heavy Duty Solvent')
  expect(clientProductName('', 'Neutral Floor Wash')).toBe('Neutral Floor Wash')
})
