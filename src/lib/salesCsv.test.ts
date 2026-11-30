import { toCsv } from './salesCsv'

test('writes a heading row and one line per row', () => {
  const csv = toCsv([{ n: 'Acme', b: 12 }, { n: 'Fresh', b: 3 }], [
    { label: 'Customer', value: (r) => r.n }, { label: 'Boxes', value: (r) => r.b },
  ])
  expect(csv).toBe('Customer,Boxes\r\nAcme,12\r\nFresh,3')
})

test('quotes values that would otherwise break a cell', () => {
  const csv = toCsv([{ n: 'Smith, Jones "SJ" Pty', i: null as string | null }], [
    { label: 'Customer', value: (r) => r.n }, { label: 'Invoice', value: (r) => r.i },
  ])
  expect(csv).toBe('Customer,Invoice\r\n"Smith, Jones ""SJ"" Pty",')
})

test('free text that a spreadsheet would run as a formula is written as text', () => {
  const rows = [
    { n: '=HYPERLINK("http://evil.example","Click")' }, { n: '@cmd' }, { n: '+61 400 000 000' },
    { n: '-Discount Co' }, { n: '\tTabbed' }, { n: '\rReturned' }, { n: 'A = B Pty' },
  ]
  expect(toCsv(rows, [{ label: 'Customer', value: (r) => r.n }]).split('\r\n').slice(1)).toEqual([
    `"'=HYPERLINK(""http://evil.example"",""Click"")"`, "'@cmd", "'+61 400 000 000",
    "'-Discount Co", "'\tTabbed", `"'\rReturned"`, 'A = B Pty',
  ])
})

test('a negative figure stays a number', () => {
  expect(toCsv([{ c: -132 }, { c: 12 }], [{ label: 'Change', value: (r) => r.c }])).toBe('Change\r\n-132\r\n12')
})
