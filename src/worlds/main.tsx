import { StrictMode, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import '@fontsource-variable/figtree'
import './worlds.css'
import { supabase } from '../supabase'
import { claudeKey } from './claude.ts'
import { phone } from './device.ts'
import { supabaseRemote } from './remote.ts'
import { Shell } from './Shell.tsx'
import { Store, type Remote } from './store.ts'

const PLANNER = '../', LAST = 'worlds.user'
const Plain = ({ children }: { children: ReactNode }) => <div className="plain"><img src="./icon.svg" alt="" width="72" height="72" /><h1>World Builder</h1>{children}</div>

function World({ remote, user, signOut }: { remote: Remote; user: string; signOut: () => void }) {
  const store = useMemo(() => new Store(remote, phone, user), [remote, user]), [, redraw] = useState(0)
  useEffect(() => {
    const off = store.subscribe(() => redraw((n) => n + 1)), hidden = () => document.visibilityState === 'hidden' ? store.leave() : void store.sync(), leave = () => store.leave(), online = () => void store.sync()
    const often = setInterval(() => { if (document.visibilityState === 'visible') void store.sync() }, 60000)
    const warn = (e: BeforeUnloadEvent) => { store.leave(); if (!store.get().stored && store.get().waiting) e.preventDefault() }
    void store.start(); void navigator.storage?.persist?.()
    document.addEventListener('visibilitychange', hidden); addEventListener('pagehide', leave); addEventListener('online', online); addEventListener('beforeunload', warn)
    return () => { off(); clearInterval(often); store.stop(); document.removeEventListener('visibilitychange', hidden); removeEventListener('pagehide', leave); removeEventListener('online', online); removeEventListener('beforeunload', warn) }
  }, [store])
  const { state } = store.get(), leave = () => void store.forget().catch(() => {}).then(signOut)
  if (state === 'homeless') return <Plain><p>Your sign-in works, but it hasn’t been added to a household.</p><button className="btn" onClick={leave}>Sign out</button></Plain>
  if (state === 'unreachable') return <Plain><p>Can’t reach your world right now. The first time needs a connection.</p><button className="btn p" onClick={() => void store.sync()}>Try again</button></Plain>
  if (state === 'opening') return <Plain><p>Opening…</p></Plain>
  return <Shell store={store} signOut={leave} planner={PLANNER} />
}

function Connected({ db }: { db: SupabaseClient }) {
  const [user, setUserNow] = useState<string | null | undefined>(() => localStorage.getItem(LAST) ?? undefined) // opens this device's copy straight away
  const setUser = (u: string | null) => { if (u) localStorage.setItem(LAST, u); else localStorage.removeItem(LAST); setUserNow(u) }
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => { if (session) setUser(session.user.id); else if (event === 'SIGNED_OUT') setUser(null) })
    void db.auth.getSession().then(({ data, error }) => { if (data.session) setUser(data.session.user.id); else if (!(isAuthRetryableFetchError(error) || !navigator.onLine) || !localStorage.getItem(LAST)) setUser(null) })
    return () => data.subscription.unsubscribe()
  }, [db])
  const remote = useMemo(() => user ? supabaseRemote(db, user) : null, [db, user])
  if (user === undefined) return <Plain><p>Opening…</p></Plain>
  if (!user || !remote) return <SignIn db={db} />
  return <World key={user} remote={remote} user={user} signOut={() => { claudeKey.forget(); void db.auth.signOut({ scope: 'local' }).finally(() => setUser(null)) }} />
}

function SignIn({ db }: { db: SupabaseClient }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    const { error } = await db.auth.signInWithPassword({ email: String(f.get('email')), password: String(f.get('password')) })
    setBusy(false)
    if (error) setError(error.code === 'invalid_credentials' ? 'That email and password don’t match. Try again.' : 'Couldn’t sign in. Check your connection and try again.')
  }
  return <Plain><form onSubmit={submit}><p className="soft">Use your family planner sign-in.</p>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    {error && <p role="alert" className="error">{error}</p>}<button className="btn p" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form></Plain>
}

/** A made-up world for trying changes on this computer. Left out of the published app. */
function Demo() {
  const [remote, setRemote] = useState<Remote | null>(null)
  useEffect(() => { if (import.meta.env.DEV) void import('./demo.ts').then((m) => setRemote(m.demoRemote())) }, [])
  return remote && <World remote={remote} user="demo" signOut={() => location.reload()} />
}

const demo = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')
createRoot(document.getElementById('root')!).render(<StrictMode>{demo ? <Demo /> : supabase ? <Connected db={supabase} /> : <Plain><p>This app isn’t connected to its database yet.</p></Plain>}</StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
