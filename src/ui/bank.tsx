import { useState, type FormEvent } from 'react'
import { money } from '../lib/budget.ts'
import { set as change } from '../lib/changes.ts'
import { fmt } from '../lib/dates.ts'
import type { BankAccount } from '../lib/types.ts'
import { stamp } from '../views/More.tsx'
import { useApp } from './app.ts'
import { Dialog } from './bits.tsx'
import { Icon } from './Icon.tsx'

const CREATE = 'https://beta-bridge.simplefin.org/simplefin/create'

export function BankCard() {
  const a = useApp(), link = a.rows.bank_links[0], on = a.rows.bank_accounts.filter((x) => x.active).length
  const text = !link ? 'Not connected.' : link.problem ?? (!on ? 'Connected. Choose which accounts to bring in.' : link.synced_at ? `${on} ${on === 1 ? 'account' : 'accounts'}, last checked ${stamp(link.synced_at, a.today)}.` : 'The first check hasn’t run yet.')
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 className="row" style={{ gap: 8 }}><Icon name="budget" /> Banks</h3>
      <p className={link?.problem ? 'error' : 'soft'} role="status" style={{ margin: '6px 0 12px' }}>{text}</p>
      <button className={'btn' + (link ? '' : ' p')} onClick={() => a.open({ kind: 'bank' })}>{link ? 'Manage banks' : 'Connect banks'}</button>
    </div>
  )
}

export function BankSheet() {
  const a = useApp(), link = a.rows.bank_links[0]
  return <Dialog title="Banks">{link ? <Connected key={link.id} /> : <Connect />}</Dialog>
}

function Connect() {
  const a = useApp(), [token, setToken] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function go(e: FormEvent) {
    e.preventDefault()
    if (!token.trim()) return setError('Paste the setup token first.')
    setBusy(true); setError('')
    const r = await a.bank('connect', token.trim())
    setToken(''); setBusy(false)
    if (r.error) setError(r.error)
  }
  return <form className="sh" style={{ padding: 0 }} onSubmit={go} noValidate>
    <p>SimpleFIN lets the planner read your transactions. It can’t move money, and your bank passwords never come here.</p>
    <p>At SimpleFIN, make a new app connection and copy its setup token. Then paste it here.</p>
    <a className="btn" href={CREATE} target="_blank" rel="noreferrer">Get a setup token</a>
    <label>Setup token<input type="password" value={token} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy} onChange={(e) => setToken(e.target.value)} /></label>
    <p className="soft sm">A token works once. Don’t send it to anyone, because it opens your transactions.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="btn p" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
  </form>
}

function Connected() {
  const a = useApp(), link = a.rows.bank_links[0], accounts = [...a.rows.bank_accounts].sort((x, y) => x.bank.localeCompare(y.bank) || x.name.localeCompare(y.name))
  const [off, setOff] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [sure, setSure] = useState(false)
  const first = !accounts.some((x) => x.active), date = (d: string) => fmt(d, { month: 'long', day: 'numeric', year: 'numeric' })
  if (!link) return null
  async function act(action: 'check' | 'disconnect') { setBusy(true); setSaid(''); const r = await a.bank(action); setBusy(false); setSaid(r.error ?? r.result ?? '') }
  const start = () => { a.run(accounts.filter((x) => !off.has(x.id)).map((x) => change('bank_accounts', x.id, { active: true }))); void act('check') }
  const row = (x: BankAccount) => <label className="cb" key={x.id} style={{ alignItems: 'start' }}><input type="checkbox" disabled={busy} checked={first ? !off.has(x.id) : x.active} onChange={(e) => {
    if (first) { const s = new Set(off); if (e.target.checked) s.delete(x.id); else s.add(x.id); setOff(s) } else a.run([change('bank_accounts', x.id, { active: e.target.checked })], e.target.checked ? `${x.name} is included from the next check` : `${x.name} is left out from now on`)
  }} /><span className="grow">{x.name}<br /><span className="soft sm">{x.bank}</span></span>{x.balance !== null && <span className="num">{money(x.balance)}</span>}</label>
  return <>
    {link.problem && <p className="error" role="alert">{link.problem} <a href="https://beta-bridge.simplefin.org/" target="_blank" rel="noreferrer">Open SimpleFIN</a></p>}
    {first ? <p>Choose the accounts to bring in. Include every checking, savings and card account you pay from, so card payments aren’t counted as spending.</p>
      : <p className="soft">{link.synced_at ? `Last checked ${stamp(link.synced_at, a.today)}. ` : ''}Checks run every six hours. Banks usually update once a day.</p>}
    <div>{accounts.map(row)}{!accounts.length && <p className="soft">No accounts were found. Check that they’re connected at SimpleFIN.</p>}</div>
    <label>Bring in transactions from<input type="date" value={link.starts_on} disabled={busy} onChange={(e) => { if (e.target.value) a.run([change('bank_links', link.id, { starts_on: e.target.value })], `Starting ${date(e.target.value)}`) }} /></label>
    <p className="soft sm">{a.home.budget_start && link.starts_on < a.home.budget_start ? 'This is before your budget’s first month. Anything you already imported from EveryDollar for those days could be counted twice.' : `Purchases before ${date(link.starts_on)} are left out.`}</p>
    {said && <p role="status"><b>{said}</b></p>}
    {first ? <button className="btn p" disabled={busy || !accounts.some((x) => !off.has(x.id))} onClick={start}>{busy ? 'Bringing them in…' : 'Bring in these accounts'}</button>
      : <button className="btn" disabled={busy} onClick={() => void act('check')}>{busy ? 'Checking…' : 'Check now'}</button>}
    {sure && <p className="late" style={{ margin: 0 }}>New transactions will stop. Everything already here stays. To end the access completely, also remove this app at SimpleFIN.</p>}
    <button className="btn d" disabled={busy} onClick={() => { if (sure) { void act('disconnect'); setSure(false) } else setSure(true) }}>{sure ? 'Yes, disconnect' : 'Disconnect banks'}</button>
  </>
}
