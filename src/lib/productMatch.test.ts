import { matchProduct } from './productMatch'

// Mirrors the real Enzyme Wizard catalogue closely enough to exercise the drift
// we actually see from the scanner.
const CATALOGUE = [
  { id: 'p1', name: 'All Purpose' },
  { id: 'p2', name: 'Glass/Stainless' },
  { id: 'p3', name: 'Grease & Waste' },
  { id: 'p4', name: 'Heavy Duty' },
  { id: 'p5', name: 'MPBK' },
  { id: 'p6', name: 'No Rinse Floor' },
  { id: 'p7', name: 'Oven & Cooktop' },
  { id: 'p8', name: 'Screen Cleaner' },
  { id: 'p9', name: 'Urine Stain/Odour' },
  { id: 'p10', name: 'Urinal Deodoriser' },
  { id: 'p11', name: "Jim's All Purpose SC" },
]
const id = (name: string) => matchProduct(name, CATALOGUE)

test('exact names match, including ones needing normalisation', () => {
  expect(id('Heavy Duty')).toBe('p4')
  expect(id('MPBK')).toBe('p5')
  expect(id('Oven & Cooktop')).toBe('p7')
  expect(id('Urine Stain/Odour')).toBe('p9')
  expect(id('Urinal Deodoriser')).toBe('p10')
  expect(id("Jim's All Purpose SC")).toBe('p11')
})

test('an exact match always wins over any fuzzy candidate', () => {
  // "All Purpose" is contained in "Jim's All Purpose SC", but the exact row must win
  expect(id('All Purpose')).toBe('p1')
})

test('matching ignores case and extra whitespace', () => {
  expect(id('  heavy   DUTY ')).toBe('p4')
  expect(id('OVEN  &  COOKTOP')).toBe('p7')
  // spelling out "&" still resolves: the catalogue tokens are contained in the scan
  expect(id('oven and cooktop')).toBe('p7')
})

test('a longer scanned name resolves to the catalogue product it contains', () => {
  // the case that prompted this: the scanner returns the Enzyme Magic wording
  expect(id('No Rinse Floor Cleaner')).toBe('p6')
  expect(id('Heavy Duty Outdoor Cleaner')).toBe('p4')
  expect(id('Urinal Deodoriser Concentrate 5L')).toBe('p10')
})

test('a shorter scanned name resolves when it is unambiguous and has two tokens', () => {
  expect(id('Urine Stain')).toBe('p9') // subset of "urine stain odour"
})

test('a single vague token does not match anything', () => {
  expect(id('Cleaner')).toBe('')
  expect(id('Floor')).toBe('')
  expect(id('Purpose')).toBe('')
})

test('names sharing only some tokens do not match', () => {
  expect(id('Glass Cleaner')).toBe('') // neither contains the other
  expect(id('Toilet Bowl XL')).toBe('') // nothing like it in the catalogue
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
  expect(matchProduct('Heavy Duty', [])).toBe('')
})
