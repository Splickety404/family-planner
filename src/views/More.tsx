import { useState } from 'react'
import { useApp, type Sheet } from '../ui/app.ts'
import { Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

function Google() {
  const a = useApp(), h = a.home, [asked, setAsked] = useState(false)
  if (!h.google_calendar_id) return null
  const when = h.google_synced_at && new Date(h.google_synced_at)
  const status = h.google_problem ? h.google_problem : when ? `Up to date. Last checked ${when.toLocaleDateString('en-CA') === a.today ? 'at' : 'on'} ${when.toLocaleString('en-US', when.toLocaleDateString('en-CA') === a.today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toLowerCase()}.` : 'Getting ready. The first copy can take a minute.'
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 className="row" style={{ gap: 8 }}><Icon name="calendar" /> Google Calendar</h3>
      <p className={h.google_problem ? 'error' : 'soft'} role="status" style={{ margin: '6px 0 12px' }}>{status}</p>
      <p className="soft sm" style={{ marginBottom: 12 }}>Events made here are copied to Google. Events added in Google show here, and can be changed only in Google.</p>
      <button className="btn" disabled={asked} onClick={() => { a.syncCalendar(); setAsked(true); setTimeout(() => setAsked(false), 5000) }}>{asked ? 'Checking…' : 'Check now'}</button>
    </div>
  )
}

export function More() {
  const a = useApp(), [sure, setSure] = useState(false)
  const rows: [string, string, string, Sheet][] = [['person', 'People', 'Everyone the planner keeps track of', { kind: 'people' }], ['palette', 'Colors and symbols', 'For people and event types', { kind: 'look' }], ['tasks', 'Task lists', 'Add, rename or remove lists', { kind: 'lists' }], ['star', 'Holidays', 'Choose which ones appear', { kind: 'holidays' }]]
  return <><Top title="More" /><div className="tl">
    <div className="card">{rows.map(([icon, name, about, sheet]) => <button className="li" key={name} onClick={() => a.open(sheet)}><Icon name={icon} /><span className="grow"><b>{name}</b><br /><span className="soft sm">{about}</span></span><Icon name="right" /></button>)}</div>
    <Google />
    <p className="soft" style={{ margin: '22px 0 10px' }}>Signed in as {a.me.display_name}, {a.home.name}</p>
    {sure && a.waiting > 0 && <p className="late" role="alert">{a.waiting === 1 ? 'One change hasn’t' : `${a.waiting} changes haven’t`} been saved yet. Signing out now will lose {a.waiting === 1 ? 'it' : 'them'}.</p>}
    <button className="btn" onClick={() => { if (a.waiting && !sure) setSure(true); else a.signOut() }}>{sure && a.waiting > 0 ? 'Sign out anyway' : 'Sign out'}</button>
  </div></>
}
