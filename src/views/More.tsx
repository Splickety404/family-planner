import { useEffect, useState } from 'react'
import { set as change } from '../lib/changes.ts'
import type { PushState, Unlinked } from '../lib/store.ts'
import { useApp, type Sheet } from '../ui/app.ts'
import { BankCard } from '../ui/bank.tsx'
import { Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

/** Shown only while the calendar is still linked to Google. */
function Google() {
  const a = useApp(), h = a.home, [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [said, setSaid] = useState<Unlinked | null>(null)
  if (said?.unlinked) return (
    <div className="card" style={{ marginTop: 16, display: 'grid', gap: 10 }}><h3 className="row" style={{ gap: 8 }}><Icon name="calendar" /> Google Calendar is unlinked</h3>
      <p role="status">{said.kept} {said.kept === 1 ? 'event' : 'events'} from Google {said.kept === 1 ? 'is' : 'are'} now the planner’s own. You can edit or delete any of them here.</p>
      {!!said.ends?.length && <p className="soft">These repeat in a way the planner can’t, such as “first Monday”, so they were added date by date for the next three years: {[...new Set(said.ends)].join(', ')}.</p>}</div>)
  if (!h.google_calendar_id) return null
  return (
    <div className="card" style={{ marginTop: 16, display: 'grid', gap: 10 }}>
      <h3 className="row" style={{ gap: 8 }}><Icon name="calendar" /> Google Calendar</h3>
      <p>Move every event into the planner and stop using Google. Events added in Google become the planner’s own, so you can edit them here.</p>
      <p className="soft sm">Nothing is deleted from Google. Its copies stay there, but they won’t update anymore. The link can’t be turned back on from here.</p>
      {(said?.problem || h.google_problem) && <p className="error" role="alert">{said?.problem ?? h.google_problem}</p>}
      {a.me.role === 'owner' && <div className="row wrap">{sure ? <><button className="btn p" disabled={busy} onClick={async () => { setBusy(true); setSaid(await a.unlinkGoogle()); setBusy(false); setSure(false) }}>{busy ? 'Moving your events…' : 'Yes, unlink Google'}</button><button className="btn" disabled={busy} onClick={() => setSure(false)}>Not now</button></>
        : <button className="btn p" onClick={() => setSure(true)}>Keep events and unlink</button>}</div>}
    </div>
  )
}

export const stamp = (iso: string, today: string) => {
  const d = new Date(iso), same = d.toLocaleDateString('en-CA') === today
  return (same ? 'at ' : 'on ') + d.toLocaleString('en-US', same ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toLowerCase()
}

function Reminders() {
  const a = useApp(), [state, setState] = useState<PushState | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { void a.push?.state(a.me.id).then(setState) }, [a.push, a.me.id])
  const prefs = a.rows.member_prefs.find((p) => p.id === a.me.id)
  const act = async (work: () => Promise<string | void>) => { setBusy(true); const said = await work(); if (said) a.say(said); setState(await a.push!.state(a.me.id)); setBusy(false) }
  if (!a.push || !state) return null
  const text = { unsupported: 'This browser can’t show reminders.', install: 'Open the planner from its Home Screen icon to turn on reminders.', denied: 'Notifications are turned off for the planner. Turn them on in the iPhone’s Settings, under Notifications.', off: 'Reminders are off on this phone.', on: 'Reminders are on for this phone.' }[state]
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 className="row" style={{ gap: 8 }}><Icon name="clock" /> Reminders</h3>
      <p className="soft" role="status" style={{ margin: '6px 0 12px' }}>{text}</p>
      {prefs && <div style={{ marginBottom: 10 }}>
        <label className="cb"><input type="checkbox" checked={prefs.event_reminders !== false} onChange={(e) => a.run([change('member_prefs', prefs.id, { event_reminders: e.target.checked })])} />Event and task reminders</label>
        <label className="cb"><input type="checkbox" checked={prefs.event_news !== false} onChange={(e) => a.run([change('member_prefs', prefs.id, { event_news: e.target.checked })])} />When someone else adds or changes an event</label>
        <label className="cb"><input type="checkbox" checked={prefs.morning_summary !== false} onChange={(e) => a.run([change('member_prefs', prefs.id, { morning_summary: e.target.checked })])} />Task summary at 8 am</label>
      </div>}
      <div className="row wrap">
        {state === 'off' && <button className="btn p" disabled={busy} onClick={() => act(() => a.push!.enable(a.me.id))}>Turn on for this phone</button>}
        {state === 'on' && <><button className="btn" disabled={busy} onClick={() => act(() => a.push!.test())}>Send a test</button>
          <button className="btn" disabled={busy} onClick={() => act(async () => { await a.push!.disable(); return 'Reminders are off for this phone' })}>Turn off</button></>}
      </div>
    </div>
  )
}

function Backup() {
  const a = useApp(), h = a.home, [busy, setBusy] = useState(false)
  if (!h.google_sheet_id) return null
  const status = h.backup_problem ?? (h.backup_at ? `Last copied ${stamp(h.backup_at, a.today)}.` : 'No copy yet. The first one happens tonight.')
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 className="row" style={{ gap: 8 }}><Icon name="tasks" /> Google Sheet backup</h3>
      <p className={h.backup_problem ? 'error' : 'soft'} role="status" style={{ margin: '6px 0 12px' }}>{status}</p>
      <p className="soft sm" style={{ marginBottom: 12 }}>Everything is copied to a Google Sheet each night. It’s a copy only: changes made in the Sheet don’t reach the app.</p>
      <div className="row wrap">
        {a.me.role === 'owner' && <button className="btn" disabled={busy} onClick={async () => { setBusy(true); a.say(await a.backupNow()); setBusy(false) }}>{busy ? 'Backing up…' : 'Back up now'}</button>}
        <a className="btn" href={'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(h.google_sheet_id)} target="_blank" rel="noreferrer">Open the Sheet</a>
      </div>
    </div>
  )
}

export function More() {
  const a = useApp(), [sure, setSure] = useState(false)
  const rows: [string, string, string, Sheet][] = [['person', 'People', 'Everyone the planner keeps track of', { kind: 'people' }], ['palette', 'Colors and symbols', 'For people and event types', { kind: 'look' }], ['tasks', 'Task lists', 'Add, rename or remove lists', { kind: 'lists' }], ['star', 'Holidays', 'Choose which ones appear', { kind: 'holidays' }],
    ...(a.me.role === 'owner' ? [['budget', 'Card due dates', 'Put payment dates on the calendar', { kind: 'cards' }], ['edit', 'App requests', 'Ask Claude to change the planner', { kind: 'requests' }], ['heart', 'Love letters', 'Write one, or read them again', { kind: 'letters' }]] as [string, string, string, Sheet][] : [])]
  return <><Top title="More" /><div className="tl">
    <div className="card">{rows.map(([icon, name, about, sheet]) => <button className="li" key={name} onClick={() => a.open(sheet)}><Icon name={icon} /><span className="grow"><b>{name}</b><br /><span className="soft sm">{about}</span></span><Icon name="right" /></button>)}</div>
    <Reminders />
    <Google />
    {a.me.role === 'owner' && <BankCard />}
    <Backup />
    <p style={{ marginTop: 22 }}><a className="soft" href="./worlds/">World Builder</a></p>
    <p className="soft" style={{ margin: '10px 0' }}>Signed in as {a.me.display_name}, {a.home.name}</p>
    {sure && a.waiting > 0 && <p className="late" role="alert">{a.waiting === 1 ? 'One change hasn’t' : `${a.waiting} changes haven’t`} been saved yet. Signing out now will lose {a.waiting === 1 ? 'it' : 'them'}.</p>}
    <button className="btn" onClick={() => { if (a.waiting && !sure) setSure(true); else a.signOut() }}>{sure && a.waiting > 0 ? 'Sign out anyway' : 'Sign out'}</button>
  </div></>
}
