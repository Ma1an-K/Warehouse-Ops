import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// jsdom applies no stylesheets, so the print-only sheet — display:none in every
// browser — is visible to queries here and every text on it matches twice. Tests
// should see what the screen shows, so it joins script and style as ignored.
configure({ defaultIgnore: 'script, style, .print-sheet, .print-sheet *' })

// Node 22+ puts its own `localStorage` on the global — a getter that returns
// undefined unless the process was started with --localstorage-file — and
// because the key already exists, jsdom's never lands on top of it. Every test
// that touched storage then died on `localStorage.clear()`. A small in-memory
// Storage is all they need.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>()
  const memory: Storage = {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => [...store.keys()][i] ?? null,
    removeItem: (k) => { store.delete(k) },
    setItem: (k, v) => { store.set(k, String(v)) },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true })
}

// jsdom has no layout, so scrollTo is unimplemented and logs on every call.
// The app scrolls to the top when it swaps full-page views; stub it out.
window.scrollTo = () => {}
