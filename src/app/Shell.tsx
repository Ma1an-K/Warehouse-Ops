import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Settings as SettingsIcon, LogOut } from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import { AppRoutes } from './routes'
import { GROUPS } from './nav'
import { WrappedAlerts } from './WrappedAlerts'
import { useWrappedCount } from '../lib/wrappedAlerts'

export function Shell() {
  const { user, role, logout } = useAuth()
  const isAdmin = role === 'admin' || role === 'owner'
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  // Wrapped Orders waiting for freight, beside the Freight menu item.
  const counts: Record<string, { n: number; what: string }> = { '/freight': { n: useWrappedCount(), what: 'wrapped' } }

  // A tap that navigates should also dismiss the drawer, or the destination sits
  // hidden behind it on a phone.
  useEffect(() => { setOpen(false) }, [pathname])

  const groups = GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.adminOnly || isAdmin) }))
    .filter((g) => g.items.length > 0)

  const nav = (
    <nav className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-4">
      <Link to="/" className="px-2">
        <span className="block font-[Archivo] text-lg font-bold tracking-tight text-[var(--nav-fg)]">Kestrel Clean</span>
        <span className="nav-heading block normal-case tracking-normal">{user?.name}</span>
      </Link>

      {groups.map((g) => (
        <div key={g.heading}>
          <p className="nav-heading">{g.heading}</p>
          <ul>
            {g.items.map((i) => {
              // Matched on path segments, not characters: a plain startsWith would
              // light "Record manufacturing" up on /manufacturing-log as well.
              const active = i.to === '/'
                ? pathname === '/'
                : pathname === i.to || pathname.startsWith(`${i.to}/`)
              const count = counts[i.to]
              const shown = count && count.n > 0 ? count : null
              return (
                <li key={i.to}>
                  <Link to={i.to} aria-current={active ? 'page' : undefined} className="nav-link"
                    aria-label={shown ? `${i.label}, ${shown.n} ${shown.what}` : undefined}>
                    <i.icon size={17} aria-hidden="true" />{i.label}
                    {shown && <span className="nav-count" aria-hidden="true">{shown.n}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}

      <div className="mt-auto border-t border-[var(--line)]/20 pt-3">
        <Link to="/settings" className="nav-link"><SettingsIcon size={17} aria-hidden="true" />Settings</Link>
        <button type="button" onClick={logout} className="nav-link w-full text-left">
          <LogOut size={17} aria-hidden="true" />Log out
        </button>
      </div>
    </nav>
  )

  return (
    <div className="min-h-screen lg:flex">
      {/* Permanent at a desk, hidden on a phone. */}
      <aside className="hidden w-60 shrink-0 bg-[var(--nav-bg)] lg:block">
        <div className="sticky top-0 h-screen">{nav}</div>
      </aside>

      {/* Drawer. The safe-area padding keeps it clear of the iPhone notch. */}
      {open && (
        <>
          <div className="fixed inset-0 z-[45] bg-[var(--scrim)] lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 bg-[var(--nav-bg)] pt-[env(safe-area-inset-top)] lg:hidden"
            role="dialog" aria-modal="true" aria-label="Menu">
            {nav}
          </aside>
        </>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Fixed, not sticky: sticky depends on every ancestor keeping a
            scrollable overflow, and the menu button is the only way back to
            navigation on a phone — it must not be able to scroll away.
            --app-header-h is this bar's height, and the content below reserves
            exactly that much; page headers stick underneath it. */}
        <header className="fixed inset-x-0 top-0 z-40 flex h-[var(--app-header-h)] items-center gap-3 border-b border-[var(--line)] bg-[var(--surface)] px-3 pt-[env(safe-area-inset-top)] lg:hidden">
          <button type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}
            className="flex h-11 w-11 items-center justify-center rounded-lg">
            <span aria-hidden="true" className="text-xl leading-none">☰</span>
          </button>
          <span className="font-[Archivo] font-bold tracking-tight">Kestrel Clean</span>
          <span className="ml-auto text-sm text-[var(--muted)]">{user?.name}</span>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 pb-[env(safe-area-inset-bottom)] pt-[var(--app-header-h)]">
          <AppRoutes />
        </main>
        <WrappedAlerts />
      </div>
    </div>
  )
}
