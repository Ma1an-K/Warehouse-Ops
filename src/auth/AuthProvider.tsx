import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { demoSignIn } from '../demo/client'
import { AuthContext, type AppUser } from './useAuth'
import { markUnlocked } from './useDailyLock'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [status, setStatus] = useState<'loading' | 'authed' | 'anon'>('loading')

  // Read inside loadUser without making it a dependency — it must keep a stable
  // identity for the onAuthStateChange subscription below.
  const userRef = useRef<AppUser | null>(null)
  const signedIn = useCallback((u: AppUser) => { userRef.current = u; setUser(u); setStatus('authed') }, [])
  const signedOut = useCallback(() => { userRef.current = null; setUser(null); setStatus('anon') }, [])

  /**
   * Resolves the profile for a session we have already been handed. It takes the
   * session as an argument rather than fetching it, which is the whole point:
   * see the onAuthStateChange subscription below.
   */
  const loadUser = useCallback(async (session: { user: { id: string } } | null) => {
    try {
      // Startup runs two races at once — getSession(), and the INITIAL_SESSION
      // the subscription emits — and either can answer "no session" *after* the
      // PIN has already been accepted. Applying that stale answer signed the
      // user straight back out, the pad reappeared, and the PIN had to be typed
      // a second time. Only an explicit sign-out clears a user we already have.
      if (!session) { if (!userRef.current) signedOut(); return }

      const { data: u, error } = await supabase.from('users')
        .select('id, name, role').eq('auth_user_id', session.user.id).single()
      if (u) { signedIn(u as AppUser); return }

      // A failed lookup is not proof the account is gone — only an empty result
      // is. Signing out on a dropped connection bounced people back to the PIN
      // pad mid-login, which read as the login being stuck.
      if (error && userRef.current) { setStatus('authed'); return }
      signedOut()
    } catch {
      // Never leave the app on the loading screen: an unreachable server is a
      // login problem, and the login screen is the one that can say so.
      if (!userRef.current) signedOut()
    }
  }, [signedIn, signedOut])

  useEffect(() => {
    let live = true

    // Opening the installed app for the first time used to stop on "Loading…"
    // until it was closed and reopened. supabase-js holds an auth lock while it
    // emits an auth event, so calling supabase.auth.getSession() from inside
    // this callback waits on a lock that is not released until the callback
    // returns — a deadlock, and status never leaves 'loading'. The callback is
    // given the session, so use that and never call back into auth from here.
    // The setTimeout releases the lock before anything else runs.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (!live) return
        // The one null session that means what it says: a real sign-out, or a
        // refresh token the server has stopped honouring.
        if (event === 'SIGNED_OUT') { signedOut(); return }
        void loadUser(session)
      }, 0)
    })

    // The first read is outside the callback, so getSession is safe here — but
    // it still talks to the network to refresh an expired token, and warehouse
    // wifi does not always answer. Sitting on a spinner for ever is the one
    // outcome to avoid; the PIN pad can at least say what went wrong.
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))
    void Promise.race([supabase.auth.getSession().then((r) => r.data.session), timeout])
      .then((session) => { if (live) void loadUser(session) })
      .catch(() => { if (live) void loadUser(null) })

    return () => { live = false; sub.subscription.unsubscribe() }
  }, [loadUser, signedOut])

  const loginWithPin = useCallback(async (pin: string) => {
    // Stands in for the login Edge Function. Same contract, no network.
    const r = demoSignIn(pin)
    if (!r.ok) return { ok: false }
    markUnlocked()
    signedIn(r.user as AppUser)
    return { ok: true }
  }, [signedIn])

  const logout = useCallback(async () => {
    await supabase.auth.signOut(); signedOut()
  }, [signedOut])

  const verifyPin = useCallback(async (pin: string): Promise<boolean> => demoSignIn(pin).ok, [])

  const value = useMemo(
    () => ({ user, role: user?.role ?? null, status, loginWithPin, logout, verifyPin }),
    [user, status, loginWithPin, logout, verifyPin],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
