import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseRemote } from './lib/remote.ts'
import { cachedUser, forget, type Remote } from './lib/store.ts'
import { Plain, Planner } from './Planner.tsx'
import { supabase } from './supabase'

export function App() {
  const demo = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')
  if (demo) return <Demo />
  if (!supabase) return <Plain title="Almost there"><p>This app isn’t connected to its database yet.</p></Plain>
  return <Connected db={supabase} />
}

/** Made-up data for trying changes on this computer. Left out of the published app. */
function Demo() {
  const [remote, setRemote] = useState<Remote | null>(null)
  useEffect(() => { if (import.meta.env.DEV) void import('./lib/demo.ts').then((m) => setRemote(m.demoRemote())) }, [])
  return remote && <Planner remote={remote} userId="demo-alex" signOut={() => {}} />
}

function Connected({ db }: { db: SupabaseClient }) {
  // Open the copy saved on this device straight away; the checks below correct it if the sign-in has ended.
  const [user, setUser] = useState<string | null | undefined>(() => cachedUser() ?? undefined), remote = useMemo(() => supabaseRemote(db), [db])
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (session) setUser(session.user.id)
      // An expired sign-in keeps unsaved changes for when the same person returns. Choosing Sign out clears them.
      else if (event === 'SIGNED_OUT') setUser(null)
    })
    db.auth.getSession().then(({ data, error }) => {
      if (data.session) setUser(data.session.user.id)
      else if (!(isAuthRetryableFetchError(error) || !navigator.onLine) || !cachedUser()) setUser(null)
    })
    return () => data.subscription.unsubscribe()
  }, [db])
  if (user === undefined) return <Plain title="Family planner"><p>Opening…</p></Plain>
  if (!user) return <SignIn db={db} />
  return <Planner key={user} remote={remote} userId={user} signOut={() => { void Promise.resolve(remote.push?.disable()).catch(() => {}).then(() => db.auth.signOut({ scope: 'local' })).finally(() => { forget(); setUser(null) }) }} />
}

function SignIn({ db }: { db: SupabaseClient }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    const { error } = await db.auth.signInWithPassword({ email: String(form.get('email')), password: String(form.get('password')) })
    setBusy(false)
    if (error) setError(error.code === 'invalid_credentials' ? 'That email and password don’t match. Try again.' : 'Couldn’t sign in. Check your connection and try again.')
  }
  return <Plain title="Family planner"><form onSubmit={submit}>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="btn p" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
  </form></Plain>
}
