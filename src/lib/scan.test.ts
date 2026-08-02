import { parseScanResponse, toSupportedImage, requestScan, ScanError } from './scan'

// A real response recorded from the live workflow (execution 75522).
const REAL = {
  output: {
    message: 'New order added to live orders for Croft & Company QLD, with invoice no - 00009063',
    client_name: 'Croft & Company QLD',
    invoice_no: '00009063',
    notes: 'Handwritten: MYERS',
    product_array: [['No Rinse Floor', '5L', 5, null, 0], ['Heavy Duty', '5L', 10, null, 0], ['Toilet Bowl', '5L', 5, null, 0]],
  },
}

test('parses a real scanner response, keeping only name, size and qty', () => {
  const out = parseScanResponse(REAL)
  expect(out.client_name).toBe('Croft & Company QLD')
  expect(out.invoice_no).toBe('00009063')
  expect(out.notes).toBe('Handwritten: MYERS')
  expect(out.lines).toEqual([
    { name: 'No Rinse Floor', size_code: '5L', qty: 5 },
    { name: 'Heavy Duty', size_code: '5L', qty: 10 },
    { name: 'Toilet Bowl', size_code: '5L', qty: 5 },
  ])
})

// The same payload arrives wrapped differently depending on how n8n's
// "Respond to Webhook" node is configured — all three must work.
test('accepts a single-element array wrapper', () => {
  const out = parseScanResponse([REAL])
  expect(out.client_name).toBe('Croft & Company QLD')
  expect(out.lines).toHaveLength(3)
})

test('accepts the order block unwrapped', () => {
  const out = parseScanResponse(REAL.output)
  expect(out.invoice_no).toBe('00009063')
  expect(out.lines).toHaveLength(3)
})

test('parses the nine-line response recorded from execution 75537', () => {
  const out = parseScanResponse({ output: {
    message: 'New order added to live orders for Executive Distributors, with invoice no - 00009064',
    client_name: 'Executive Distributors',
    invoice_no: '00009064',
    notes: 'Handwritten: (asterisk next to EWMM20L) You can pack this order but please wait',
    product_array: [
      ['Urine Stain/Odour Empty', '750ml', 2, null, 0], ['Oven & Cooktop', '500ml', 1, null, 0],
      ['No Rinse Floor', '5L', 3, null, 0], ['Urinal Deodoriser', '5L', 3, null, 0],
      ['Heavy Duty', '5L', 1, null, 0], ['No Rinse Floor', '20L', 1, null, 0],
      ['Grease & Waste', '20L', 1, null, 0], ['Urine Stain/Odour', '20L', 1, null, 0],
      ['MPBK', '20L', 1, null, 0],
    ],
  } })
  expect(out.client_name).toBe('Executive Distributors')
  expect(out.lines).toHaveLength(9)
  // the same product at two sizes must survive as two distinct lines
  expect(out.lines.filter((l) => l.name === 'No Rinse Floor').map((l) => l.size_code)).toEqual(['5L', '20L'])
})

test('tolerates missing optional text fields', () => {
  const out = parseScanResponse({ output: { client_name: 'Acme', product_array: [['X', '1L', 2]] } })
  expect(out).toMatchObject({ client_name: 'Acme', invoice_no: '', notes: '' })
  expect(out.lines).toEqual([{ name: 'X', size_code: '1L', qty: 2 }])
})

test.each([
  ['no output', {}],
  ['output not an object', { output: 'nope' }],
  ['product_array missing', { output: { client_name: 'A' } }],
  ['product_array not an array', { output: { client_name: 'A', product_array: 'nope' } }],
  ['entry not an array', { output: { client_name: 'A', product_array: ['nope'] } }],
  ['entry too short', { output: { client_name: 'A', product_array: [['X', '1L']] } }],
  ['qty not a number', { output: { client_name: 'A', product_array: [['X', '1L', 'five']] } }],
])('rejects a malformed response: %s', (_label, body) => {
  expect(() => parseScanResponse(body)).toThrow(ScanError)
  try { parseScanResponse(body) } catch (e) { expect((e as ScanError).code).toBe('BAD_RESPONSE') }
})

const fileOf = (name: string, type: string) => new File([new Uint8Array([1, 2, 3])], name, { type })

test.each(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])('%s is passed through untouched', async (type) => {
  const f = fileOf('invoice.jpg', type)
  expect(await toSupportedImage(f)).toBe(f)
})

test('an unreadable format (iPhone HEIC) is rejected rather than reaching the scanner', async () => {
  // jsdom has no canvas, which is also the real fallback path in Chrome: it
  // cannot decode HEIC, so conversion is impossible and we must fail clearly.
  await expect(toSupportedImage(fileOf('IMG_6682.heic', 'image/heic'))).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE' })
})

// ---------------------------------------------------------- the proxy request
//
// The webhook URL used to ship in the client bundle, so anyone who opened dev
// tools could burn the account's vision-model credits. It now sits behind an
// Edge Function that requires a session, and these cover the round trip.

const REAL_TEXT = JSON.stringify(REAL)
const anImage = () => new File([new Uint8Array([1, 2, 3])], 'invoice.jpg', { type: 'image/jpeg' })
const call = (over: Partial<Parameters<typeof requestScan>[0]> = {}) => requestScan({
  endpoint: 'https://p.example/functions/v1/scan', accessToken: 'tok-1',
  image: anImage(), allocate: true, employeeName: 'Tom', ...over,
})

afterEach(() => { vi.unstubAllGlobals() })

const respond = (r: Partial<{ ok: boolean; status: number; text: () => Promise<string> }>) => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => REAL_TEXT, ...r })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

test('sends the image to the proxy under the caller session, not to the webhook', async () => {
  const fetchMock = respond({})
  await call()

  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('https://p.example/functions/v1/scan')
  expect(init.method).toBe('POST')
  // The session is what stops a stranger spending the credits.
  expect(init.headers.Authorization).toBe('Bearer tok-1')
  // Never set Content-Type by hand on a FormData body — it must carry the
  // generated multipart boundary or the upstream cannot split the parts.
  expect(init.headers['Content-Type']).toBeUndefined()

  const form = init.body as FormData
  expect((form.get('data0') as File).name).toBe('invoice.jpg')
  expect(form.get('allocate')).toBe('true')
  expect(form.get('employee_name')).toBe('Tom')
})

test('parses a body that arrives as text/plain, as the Respond node sends it', async () => {
  respond({ text: async () => REAL_TEXT })
  const out = await call()
  expect(out.invoice_no).toBe('00009063')
  expect(out.lines).toHaveLength(3)
})

test('an unreachable proxy is NETWORK', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await expect(call()).rejects.toMatchObject({ code: 'NETWORK' })
})

test('without a session nothing is sent — the proxy would only reject it', async () => {
  const fetchMock = respond({})
  await expect(call({ accessToken: null })).rejects.toMatchObject({ code: 'HTTP', status: 401 })
  expect(fetchMock).not.toHaveBeenCalled()
})

test('the server saying the webhook is unset surfaces as NOT_CONFIGURED, not a bare failure', async () => {
  respond({ ok: false, status: 503, text: async () => JSON.stringify({ error: 'NOT_CONFIGURED' }) })
  await expect(call()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
})

test('any other upstream failure keeps its status', async () => {
  respond({ ok: false, status: 502, text: async () => 'bad gateway' })
  await expect(call()).rejects.toMatchObject({ code: 'HTTP', status: 502 })
})

test('a non-JSON body is BAD_RESPONSE and quotes what arrived', async () => {
  respond({ text: async () => '<html>Gateway Timeout</html>' })
  await expect(call()).rejects.toMatchObject({ code: 'BAD_RESPONSE', detail: '<html>Gateway Timeout</html>' })
})

test('JSON of the wrong shape is BAD_RESPONSE and quotes it too', async () => {
  respond({ text: async () => '{"output":{"client_name":"A"}}' })
  await expect(call()).rejects.toMatchObject({ code: 'BAD_RESPONSE', detail: '{"output":{"client_name":"A"}}' })
})
