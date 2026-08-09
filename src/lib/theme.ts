import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark' | 'system'

export const THEME_KEY = 'kc-theme'

const isTheme = (v: unknown): v is Theme => v === 'light' || v === 'dark' || v === 'system'

export function readTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    return isTheme(stored) ? stored : 'system'
  } catch {
    // Private browsing can refuse storage; the app still has to render.
    return 'system'
  }
}

function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

/** Resolves 'system' against the device setting and paints the class. */
export function applyTheme(theme: Theme): void {
  const dark = theme === 'dark' || (theme === 'system' && prefersDark())
  document.documentElement.classList.toggle('dark', dark)
}

export function useTheme(): { theme: Theme; setTheme: (t: Theme) => void } {
  const [theme, set] = useState<Theme>(readTheme)

  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system' || typeof matchMedia !== 'function') return
    // On 'system' the device can change under us — at dusk, most often.
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  function setTheme(t: Theme) {
    set(t)
    try { localStorage.setItem(THEME_KEY, t) } catch { /* nothing to do */ }
    applyTheme(t)
  }

  return { theme, setTheme }
}
