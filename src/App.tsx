import { useEffect, useState, type FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

type Member = { id: string; user_id: string | null; display_name: string; color: string; role: string; households: { name: string } | null }

export function App() {
  if (!supabase) return <Notice title="Almost there">This app isn’t connected to its database yet.</Notice>
  return <Connected db={supabase} />
}

function Connected({ db }: { db: SupabaseClient }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = db.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [db])
  if (session === undefined) return <Notice title="Family planner">Opening…</Notice>
  return session ? <Household key={session.user.id} db={db} userId={session.user.id} /> : <SignIn db={db} />
}

function SignIn({ db }: { db: SupabaseClient }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    const { error } = await db.auth.signInWithPassword({ email: String(form.get('email')), password: String(form.get('password')) })
    setBusy(false)
    if (error) setError(error.code === 'invalid_credentials' ? 'That email and password don’t match. Try again.' : 'Couldn’t sign in. Check your connection and try again.')
  }
  return (
    <main>
      <h1>Family planner</h1>
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  )
}

function Household({ db, userId }: { db: SupabaseClient; userId: string }) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    db.from('members').select('id,user_id,display_name,color,role,households(name)').order('created_at').returns<Member[]>()
      .then(({ data, error }) => (error ? setFailed(true) : setMembers(data)))
  }, [db])
  const signOut = <button className="quiet" onClick={() => db.auth.signOut({ scope: 'local' })}>Sign out</button>
  if (failed) return <Notice title="Can’t load your household">Check your connection and reopen the app.{signOut}</Notice>
  if (!members) return <Notice title="Family planner">Opening…</Notice>
  const me = members.find((m) => m.user_id === userId)
  if (!me) return <Notice title="No household yet">Your sign-in works, but it hasn’t been added to a household.{signOut}</Notice>
  return (
    <main>
      <h1>Hi, {me.display_name}</h1>
      <p>{me.households?.name}</p>
      <ul>{members.map((m) => <li key={m.id}><span className={'dot ' + m.color} aria-hidden="true">{m.display_name[0]}</span>{m.display_name}</li>)}</ul>
      <p className="soft">You’re signed in and connected. Calendar and tasks come next.</p>
      {signOut}
    </main>
  )
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return <main><h1>{title}</h1><div className="notice">{children}</div></main>
}
