import { useState } from 'react'
import { useApp, type Sheet } from '../ui/app.ts'
import { Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

export function More() {
  const a = useApp(), [sure, setSure] = useState(false)
  const rows: [string, string, string, Sheet][] = [['palette', 'Colors and symbols', 'For people and event types', { kind: 'look' }], ['tasks', 'Task lists', 'Add, rename or remove lists', { kind: 'lists' }], ['star', 'Holidays', 'Choose which ones appear', { kind: 'holidays' }]]
  return <><Top title="More" /><div className="tl">
    <div className="card">{rows.map(([icon, name, about, sheet]) => <button className="li" key={name} onClick={() => a.open(sheet)}><Icon name={icon} /><span className="grow"><b>{name}</b><br /><span className="soft sm">{about}</span></span><Icon name="right" /></button>)}</div>
    <p className="soft" style={{ margin: '22px 0 10px' }}>Signed in as {a.me.display_name}, {a.home.name}</p>
    {sure && a.waiting > 0 && <p className="late" role="alert">{a.waiting === 1 ? 'One change hasn’t' : `${a.waiting} changes haven’t`} been saved yet. Signing out now will lose {a.waiting === 1 ? 'it' : 'them'}.</p>}
    <button className="btn" onClick={() => { if (a.waiting && !sure) setSure(true); else a.signOut() }}>{sure && a.waiting > 0 ? 'Sign out anyway' : 'Sign out'}</button>
  </div></>
}
