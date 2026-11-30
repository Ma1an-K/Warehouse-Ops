/**
 * The app calls its Edge Functions with plain `fetch`, as production does. In
 * the demo there is no server behind that URL, so calls to /functions/v1/* are
 * answered here, from the in-memory world; everything else goes to the network
 * untouched. Installed once, from main.tsx — tests mock fetch themselves.
 */
import { demoFunction } from './freight'
import { demoDb } from './client'

export function installFetchShim(): void {
  const real = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const m = /\/functions\/v1\/(freight-sync|freight)\b/.exec(url)
    if (!m) return real(input, init)
    let body: Record<string, unknown> = {}
    try { body = JSON.parse(String(init?.body ?? '{}')) } catch { /* an empty body is fine */ }
    // A beat of latency, so the "Getting quotes…" states are seen rather than flashed.
    await new Promise((r) => setTimeout(r, 450))
    const r = demoFunction(demoDb(), m[1], body)
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } })
  }
}
