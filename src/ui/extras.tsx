// App requests, and credit card due dates.
import { useState, type FormEvent } from 'react'
import { cardId, cardName, cardsIn, dueOps } from '../lib/cards.ts'
import { del, deleteEvent, newId, put, set as change } from '../lib/changes.ts'
import { shortDate } from '../lib/dates.ts'
import type { AppRequest } from '../lib/types.ts'
import { useApp } from './app.ts'
import { Dialog } from './bits.tsx'

const STATUS: Record<AppRequest['status'], string> = { new: 'Waiting for Claude', question: 'Claude has a question', ready: 'Built, waiting to be published', live: 'Live', declined: 'Not done' }

export function RequestsSheet() {
  const a = useApp(), [text, setText] = useState(''), all = [...a.rows.app_requests].sort((x, y) => y.asked_at.localeCompare(x.asked_at))
  const open = all.filter((r) => r.status !== 'live' && r.status !== 'declined'), past = all.filter((r) => !open.includes(r))
  function send(e: FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    a.run([put('app_requests', { id: newId(), household_id: a.home.id, asked_by: a.me.id, text: text.trim(), status: 'new', reply: '', answer: '', asked_at: new Date().toISOString() } satisfies AppRequest)], 'Request added')
    setText('')
  }
  return <Dialog title="App requests">
    <form className="sh" style={{ padding: 0 }} onSubmit={send}><label>What would you like the planner to do?<textarea rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className="btn p" disabled={!text.trim()}>Send request</button></form>
    <p className="soft sm">Claude looks at new requests every morning. Please don’t include passwords or account numbers.</p>
    {open.map((r) => <RequestRow key={r.id} r={r} />)}
    {past.length > 0 && <details><summary>Finished ({past.length})</summary>{past.map((r) => <RequestRow key={r.id} r={r} />)}</details>}
  </Dialog>
}

function RequestRow({ r }: { r: AppRequest }) {
  const a = useApp(), [answer, setAnswer] = useState(''), who = a.people.find((p) => p.id === r.asked_by)?.display_name
  return <div className="ask"><p style={{ whiteSpace: 'pre-wrap' }}>{r.text}</p>
    <p className="soft sm">{who && `${who}, `}{shortDate(new Date(r.asked_at).toLocaleDateString('en-CA'), a.today)}. <b>{STATUS[r.status]}</b></p>
    {r.reply && <p className="say">{r.reply}</p>}{r.answer && <p className="soft">You said: {r.answer}</p>}
    {r.status === 'question' && <><label>Your answer<textarea rows={2} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
      <button className="btn p" disabled={!answer.trim()} onClick={() => { a.run([change('app_requests', r.id, { status: 'new', answer: [r.answer, answer.trim()].filter(Boolean).join('\n').slice(0, 4000) })], 'Answer sent'); setAnswer('') }}>Send answer</button></>}
    {r.status !== 'ready' && <button className="btn" onClick={() => a.run([del('app_requests', r.id)], 'Request removed')}>Remove</button>}</div>
}

export function CardsSheet() {
  const a = useApp(), [more, setMore] = useState<string[]>([]), [name, setName] = useState(''), names = [...new Set([...cardsIn(a.rows, a.home.id), ...more])]
  const event = (account: string) => a.rows.events.find((e) => e.id === cardId(a.home.id, account))
  const start = () => Object.fromEntries(names.map((n) => [n, event(n) ? String(+event(n)!.starts_on.slice(8)) : '']))
  const [days, setDays] = useState<Record<string, string>>(start)
  function save(e: FormEvent) {
    e.preventDefault()
    const ops = names.flatMap((n) => { const old = event(n), day = +(days[n] ?? ''); return day ? dueOps(a.rows, a.home.id, n, day, a.today) : old ? deleteEvent(a.rows, old, old.starts_on, 'all') : [] })
    if (ops.length) a.run(ops, 'Card due dates are on the calendar')
    a.close()
  }
  return <Dialog title="Card due dates">
    <p>Choose the day each payment is due, from the card’s statement or website. It’s added to the calendar every month, with a reminder two days before.</p>
    <form className="sh" style={{ padding: 0 }} onSubmit={save}>
      {names.map((n) => <label key={n}>{cardName(n)}<select value={days[n] ?? ''} onChange={(e) => setDays({ ...days, [n]: e.target.value })}><option value="">Not on the calendar</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? 'The last day of the month' : `Day ${i + 1}`}</option>)}</select></label>)}
      <div className="row"><input className="grow" aria-label="Another card’s name" placeholder="Another card’s name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button type="button" className="btn" disabled={!cardName(name)} onClick={() => { setMore([...more, cardName(name)]); setName('') }}>Add card</button></div>
      <button className="btn p">Save</button></form>
  </Dialog>
}
