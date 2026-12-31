// Love letters between the household's owners, and the envelope that opens.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { del, newId, put, set as change } from '../lib/changes.ts'
import { DRAFT } from '../lib/store.ts'
import type { Letter } from '../lib/types.ts'
import { COLORS, tint, useApp, type AppState } from './app.ts'
import { Dialog } from './bits.tsx'
import { Icon } from './Icon.tsx'

const PAPERS = ['blush', 'gold', 'sage', 'sky', 'lavender']
/** Who this person can write to: the household's other owners, once they have a sign-in. */
export const sweethearts = (a: Pick<AppState, 'me' | 'people'>) => a.me.role !== 'owner' ? [] : a.people.filter((p) => p.id !== a.me.id && p.role === 'owner' && p.user_id)
export const sealedFor = (letters: Letter[], me: string) => letters.filter((l) => l.to_id === me && !l.opened_at).sort((x, y) => x.written_at.localeCompare(y.written_at))
const when = (at: string) => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const nameOf = (a: AppState, id: string) => a.people.find((p) => p.id === id)?.display_name ?? 'Someone'

/** Brings up sealed letters when the app is opened or returned to, never in the middle of using it. */
export function LetterCall({ busy, reading }: { busy: boolean; /** The letter on screen now. */ reading: string | null }) {
  const a = useApp(), [visit, setVisit] = useState(0), until = useRef(0), shown = useRef(new Set<string>()), queue = useRef<string[]>([])
  useEffect(() => {
    const arrive = () => { if (document.visibilityState !== 'visible') return; until.current = Date.now() + 20000; shown.current.clear(); setVisit((v) => v + 1) }
    arrive(); document.addEventListener('visibilitychange', arrive)
    return () => document.removeEventListener('visibilitychange', arrive)
  }, [])
  const letters = a.rows.love_letters, me = a.me.id, { open } = a
  useEffect(() => {
    const sealed = sealedFor(letters, me).map((l) => l.id)
    if (reading) shown.current.add(reading) // leaving and coming back while it's up doesn't call it again
    if (Date.now() < until.current) for (const id of sealed) if (!shown.current.has(id)) { shown.current.add(id); queue.current.push(id) }
    if (busy) return
    queue.current = queue.current.filter((id) => sealed.includes(id))
    const id = queue.current.shift()
    if (id) open({ kind: 'letter', id })
  }, [letters, me, busy, reading, visit, open])
  return null
}

export function LetterView({ id }: { id: string }) {
  const a = useApp(), l = a.rows.love_letters.find((x) => x.id === id), ref = useRef<HTMLDialogElement>(null), [step, setStep] = useState<'sealed' | 'opening' | 'open'>('sealed'), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => { clearTimeout(timer.current); d?.close() } }, [])
  if (!l) return null
  const from = nameOf(a, l.from_id)
  function unseal() {
    if (step !== 'sealed') return
    if (l!.to_id === a.me.id && !l!.opened_at) a.run([change('love_letters', l!.id, { opened_at: new Date().toISOString() })])
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    setStep(still ? 'open' : 'opening')
    if (!still) timer.current = setTimeout(() => setStep('open'), 1900)
  }
  return <dialog ref={ref} className={'love ' + step} style={tint(l.paper)} aria-label={`A letter from ${from}`} onCancel={(e) => { e.preventDefault(); a.close() }}>
    <button className="ib shut" aria-label={step === 'sealed' ? 'Save for later' : 'Close'} onClick={a.close}><Icon name="x" /></button>
    {step !== 'open' ? <div className="mail">
      <h2>{from === a.me.display_name ? 'Your letter' : `A letter from ${from}`}</h2>
      <button className="env" aria-label="Open the letter" onClick={unseal}>
        <span className="back" /><span className="sheet"><i /><i /><i /></span><span className="flap" /><span className="pocket" /><span className="to">For {nameOf(a, l.to_id)}</span>
        <span className="seal"><Heart /></span></button>
      <p aria-hidden="true">{step === 'sealed' ? 'Tap to open' : '\u00a0'}</p>
    </div> : <article className="paper" tabIndex={-1}>
      <p className="dear">Dear {nameOf(a, l.to_id)},</p><p className="words">{l.text}</p><p className="dear sign">Love, {from}</p>
      <p className="sm soft">{when(l.written_at)}</p></article>}
    {step !== 'sealed' && <div className="hearts" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <span key={i} style={{ '--x': `${(i * 37 + 9) % 96}%`, '--d': `${(i * 0.31) % 2.2}s`, '--z': `${14 + (i * 7) % 18}px` } as React.CSSProperties}><Heart /></span>)}</div>}
  </dialog>
}
const Heart = () => <svg viewBox="0 0 24 24"><path d="M12 21S3 15 3 8.500a4.800 4.800 0 0 1 9-2.300 4.800 4.800 0 0 1 9 2.300C21 15 12 21 12 21z" /></svg>

const readDraft = (): string => { try { return localStorage.getItem(DRAFT) ?? '' } catch { return '' } }
export function LettersSheet() {
  const a = useApp(), others = sweethearts(a), [to, setTo] = useState(others[0]?.id ?? ''), [paper, setPaper] = useState('blush'), [text, setText] = useState(readDraft)
  const write = (t: string) => { setText(t); try { if (t) localStorage.setItem(DRAFT, t); else localStorage.removeItem(DRAFT) } catch { /* no room: the letter is still on screen */ } }
  const all = [...a.rows.love_letters].sort((x, y) => y.written_at.localeCompare(x.written_at)), got = all.filter((l) => l.to_id === a.me.id), sent = all.filter((l) => l.from_id === a.me.id), dear = nameOf(a, to)
  function send(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || !to) return
    a.run([put('love_letters', { id: newId(), household_id: a.home.id, from_id: a.me.id, to_id: to, text: text.trim(), paper, written_at: new Date().toISOString(), opened_at: null } satisfies Letter)], `Sealed. ${dear} will see it next time they open the planner.`)
    write(''); a.close()
  }
  return <Dialog title="Love letters">
    {others.length > 0 ? <form className="sh write" style={{ padding: 0 }} onSubmit={send}>
      {others.length > 1 && <label>To<select value={to} onChange={(e) => setTo(e.target.value)}>{others.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>}
      <label>Dear {dear},<textarea rows={7} maxLength={10000} style={tint(paper)} value={text} onChange={(e) => write(e.target.value)} /></label>
      <fieldset className="sw row wrap"><legend>Paper</legend>{PAPERS.map((k) => <label key={k} title={COLORS[k][0]}><input type="radio" name="paper" aria-label={COLORS[k][0]} checked={paper === k} onChange={() => setPaper(k)} /><span style={tint(k)}><b /></span></label>)}</fieldset>
      <button className="btn p" disabled={!text.trim()}><Icon name="heart" />Seal and send</button>
      <p className="soft sm">Only you and {dear} can read your letters.</p></form> : <p className="soft">Once another owner has a sign-in, you can write to them here.</p>}
    {got.length > 0 && <section><h3>For you</h3>{got.map((l) => <button key={l.id} className="post" style={tint(l.paper)} onClick={() => a.open({ kind: 'letter', id: l.id })}><Icon name="heart" /><span className="grow"><b>{l.opened_at ? `From ${nameOf(a, l.from_id)}` : `A sealed letter from ${nameOf(a, l.from_id)}`}</b><span className="soft sm">{when(l.written_at)}</span></span><Icon name="right" /></button>)}</section>}
    {sent.length > 0 && <section><h3>From you</h3>{sent.map((l) => <div key={l.id} className="row"><button className="post grow" style={tint(l.paper)} onClick={() => a.open({ kind: 'letter', id: l.id })}><Icon name="heart" /><span className="grow"><b>To {nameOf(a, l.to_id)}</b><span className="soft sm">{l.opened_at ? `Opened ${when(l.opened_at)}` : 'Not opened yet'}</span></span></button>
      {!l.opened_at && <button className="btn" onClick={() => a.run([del('love_letters', l.id)], 'Letter taken back')}>Take back</button>}</div>)}</section>}
  </Dialog>
}
