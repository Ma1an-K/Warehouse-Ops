import { useMutation } from '@tanstack/react-query'
import { useAuth } from '../auth/useAuth'
import { supabase } from './supabase'
import { parseShipTo, type ShipTo } from './shipTo'

export type ScannedLine = { name: string; size_code: string; qty: number }
export type ScannedOrder = {
  client_name: string
  invoice_no: string
  notes: string
  lines: ScannedLine[]
  ship_to: ShipTo | null
  /** The invoice's "Purchase Order No.", trimmed; '' when the scan did not read one. */
  purchase_order: string
}

export type ScanErrorCode = 'NOT_CONFIGURED' | 'NETWORK' | 'BAD_RESPONSE' | 'HTTP' | 'UNSUPPORTED_IMAGE'

/**
 * What the scanner's vision model accepts. An iPhone's default HEIC is NOT on
 * this list — a .heic upload fails inside n8n with a 400 from the image node,
 * so it has to be caught or converted here.
 */
export const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

export class ScanError extends Error {
  code: ScanErrorCode
  status?: number
  /** A short excerpt of what actually arrived, so a shape mismatch is diagnosable. */
  detail?: string
  constructor(code: ScanErrorCode, status?: number, detail?: string) {
    super(code)
    this.code = code
    this.status = status
    this.detail = detail
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Same cap as the database (_clean_po in 0064). */
export const PURCHASE_ORDER_MAX = 50

/**
 * The scan prompt writes "None" when the PO box is blank. Anything that is not
 * a usable string is no PO rather than a failed scan.
 */
function parsePurchaseOrder(v: unknown): string {
  const po = str(v).trim()
  return po.toLowerCase() === 'none' ? '' : po.slice(0, PURCHASE_ORDER_MAX)
}

/**
 * The scanner response is external and un-versioned, so every field is checked
 * before use — rendering `undefined` into the review form would be worse than
 * an explicit failure. Only [name, size, qty] are read; the trailing status and
 * filled_quant elements are the old pipeline's allocation bookkeeping.
 */
export function parseScanResponse(body: unknown): ScannedOrder {
  // n8n's "Respond to Webhook" sends either a bare object or a single-element
  // array depending on its respond-with setting, and some configurations return
  // the order block unwrapped. Accept all three rather than depend on a setting
  // in a workflow we do not own.
  const unwrapped = Array.isArray(body) ? body[0] : body
  const root = unwrapped as { output?: unknown; product_array?: unknown }
  const out = root?.output ?? (root?.product_array !== undefined ? root : undefined)
  if (!out || typeof out !== 'object') throw new ScanError('BAD_RESPONSE')
  const o = out as {
    client_name?: unknown; invoice_no?: unknown; notes?: unknown; product_array?: unknown; ship_to?: unknown; purchase_order?: unknown
  }
  if (!Array.isArray(o.product_array)) throw new ScanError('BAD_RESPONSE')

  const lines: ScannedLine[] = o.product_array.map((entry) => {
    if (!Array.isArray(entry) || entry.length < 3) throw new ScanError('BAD_RESPONSE')
    const [name, size, qty] = entry
    if (typeof name !== 'string' || typeof size !== 'string' || typeof qty !== 'number' || !Number.isFinite(qty)) {
      throw new ScanError('BAD_RESPONSE')
    }
    return { name: name.trim(), size_code: size.trim(), qty }
  })

  // The address and the PO are bonuses: a workflow that does not send them, or
  // sends them unreadable, still yields an order.
  return {
    client_name: str(o.client_name), invoice_no: str(o.invoice_no), notes: str(o.notes), lines,
    ship_to: parseShipTo(o.ship_to), purchase_order: parsePurchaseOrder(o.purchase_order),
  }
}

/**
 * Returns the file unchanged when its type is already accepted. Otherwise tries to
 * re-encode it to JPEG through a canvas, which works only when the browser itself
 * can decode the format — Safari decodes HEIC, Chrome does not. When it can't,
 * throws UNSUPPORTED_IMAGE so the worker gets told what to do instead of a 400
 * surfacing from deep inside n8n.
 */
export async function toSupportedImage(file: File): Promise<File> {
  if (SUPPORTED_IMAGE_TYPES.includes(file.type)) return file

  // Checked before decoding so an environment without canvas fails fast
  // rather than waiting on an image load that will never settle.
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof canvas.toBlob !== 'function') throw new ScanError('UNSUPPORTED_IMAGE')

  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new ScanError('UNSUPPORTED_IMAGE'))
      el.src = url
    })
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    ctx.drawImage(img, 0, 0)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.9))
    if (!blob) throw new ScanError('UNSUPPORTED_IMAGE')
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Sends the image to the scan proxy and returns what the scanner made of it.
 *
 * It goes to our own Edge Function rather than straight to the n8n webhook.
 * The webhook takes no authentication, so while its address shipped in the
 * client bundle anybody who opened dev tools could point images at it and spend
 * the account's vision-model credits. The proxy holds that address server-side
 * and requires a session; the workflow itself is untouched.
 */
export async function requestScan(opts: {
  endpoint: string
  accessToken: string | null
  image: File
  allocate: boolean
  employeeName: string
}): Promise<ScannedOrder> {
  // No session, no scan. Sending it anyway would only earn a 401 after
  // uploading a photo over the warehouse's connection.
  if (!opts.accessToken) throw new ScanError('HTTP', 401)

  const form = new FormData()
  form.append('data0', opts.image, opts.image.name)
  form.append('allocate', String(opts.allocate))
  form.append('employee_name', opts.employeeName)

  let res: Response
  try {
    // No Content-Type header: fetch generates the multipart boundary, and
    // setting it by hand leaves the boundary off and the parts unsplittable.
    res = await fetch(opts.endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.accessToken}` },
      body: form,
    })
  } catch {
    throw new ScanError('NETWORK')
  }

  // The webhook's Respond node is configured to reply with TEXT, so the body
  // may arrive as application/json OR as text/plain containing JSON. Read it
  // raw and parse ourselves rather than trusting the content type.
  const raw = await res.text()

  if (!res.ok) {
    // The proxy says so when the webhook address was never set on the server —
    // worth distinguishing, since that is a configuration job, not a retry.
    try {
      if ((JSON.parse(raw) as { error?: string })?.error === 'NOT_CONFIGURED') {
        throw new ScanError('NOT_CONFIGURED')
      }
    } catch (e) {
      if (e instanceof ScanError) throw e
    }
    throw new ScanError('HTTP', res.status)
  }

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw new ScanError('BAD_RESPONSE', undefined, raw.slice(0, 120))
  }
  try {
    return parseScanResponse(body)
  } catch {
    throw new ScanError('BAD_RESPONSE', undefined, raw.slice(0, 120))
  }
}

export function useScanOrder() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (v: { file: File; allocate: boolean }): Promise<ScannedOrder> => {
      const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
      if (!base) throw new ScanError('NOT_CONFIGURED')

      const image = await toSupportedImage(v.file)
      const { data } = await supabase.auth.getSession()

      return requestScan({
        endpoint: `${base}/functions/v1/scan`,
        accessToken: data.session?.access_token ?? null,
        image,
        allocate: v.allocate,
        employeeName: user?.name ?? '',
      })
    },
  })
}
