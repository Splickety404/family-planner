import { useEffect, useState, type FormEvent } from 'react'
import { Dialog, Icon, Key } from './bits.tsx'
import { claudeKey } from './claude.ts'
import { BUILT_IN, COMMANDS, TYPED, type Group } from './commands.ts'
import { parse, toDom } from './schema.ts'
import type { Store } from './store.ts'
import { exportFile, fileName, planImport, readFile } from './transfer.ts'
import { byName, titleCase, type Entry, type Version } from './types.ts'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
type Say = (text: string) => void

/** Article text, shown but not editable. */
export const Reading = ({ html, className = '' }: { html: string; className?: string }) => <div className={'article reading ' + className} ref={(el) => { el?.replaceChildren(html ? toDom(parse(html)) : '') }} />

export function Help({ close }: { close: () => void }) {
  const groups: Group[] = ['Text', 'Paragraphs', 'Editing', 'Links', 'Find', 'Getting around', 'Entry', 'View']
  const row = (name: string, keys: string[]) => <div className="kr" key={name}><span>{name}</span><span className="ks">{keys.map((k) => <Key key={k} k={k} />)}</span></div>
  return (
    <Dialog title="Keyboard shortcuts" close={close} wide><div className="help" tabIndex={0} data-first>
      {groups.map((g) => <section key={g}><h3>{g}</h3>{COMMANDS.filter((c) => c.group === g && c.keys?.length).map((c) => row(c.name, c.keys!))}</section>)}
      <section><h3>Moving and basics</h3>{BUILT_IN.map(([n, k]) => row(n, k))}</section>
      <section><h3>Type these at the start of a line</h3>{TYPED.map(([k, n]) => <div className="kr" key={k}><span>{n}</span><span className="ks"><code>{k}</code></span></div>)}</section>
      <p className="soft">In a web browser tab, the browser keeps a few of these for itself, such as new window. They work when World Builder is opened from the Home Screen.</p>
    </div></Dialog>
  )
}

export function LinkForm({ href, needsText, close, save, remove }: { href: string; needsText: boolean; close: () => void; save: (href: string, text: string) => void; remove?: () => void }) {
  const [problem, setProblem] = useState('')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), raw = String(f.get('url')).trim(), url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : /^[^\s@/]+@[^\s@/]+$/.test(raw) ? 'mailto:' + raw : 'https://' + raw
    if (!raw || !/^(https?:\/\/.|mailto:.|tel:.)/i.test(url) || /\s/.test(url)) return setProblem('Enter a web address, such as example.com.')
    close(); save(url, String(f.get('text') ?? '').trim() || raw)
  }
  return <Dialog title="Web link" close={close}><form onSubmit={submit}>
    <label>Address<input data-first name="url" defaultValue={href} inputMode="url" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} onFocus={(e) => e.target.select()} enterKeyHint="done" /></label>
    {needsText && <label>Text to show<input name="text" placeholder="Same as the address" enterKeyHint="done" /></label>}
    {problem && <p role="alert" className="error">{problem}</p>}
    <div className="row"><button className="btn p">Save link</button>{remove && <button type="button" className="btn" onClick={() => { close(); remove() }}>Remove link</button>}</div>
  </form></Dialog>
}

export function History({ entry, store, close, restore }: { entry: Entry; store: Store; close: () => void; restore: (html: string) => void }) {
  const [list, setList] = useState<Version[] | null | undefined>(null), [on, setOn] = useState(0)
  useEffect(() => { void store.flush().then(() => store.versions(entry.id)).then(setList) }, [store, entry.id])
  const v = list?.[on]
  return (
    <Dialog title="Earlier versions" close={close} wide>
      {list === null ? <p className="soft">Loading…</p> : !list ? <p>Earlier versions need a connection. Try again when you’re online.</p> : !v ? <p>No earlier versions yet. One is kept about every ten minutes while you edit.</p> :
        <div className="versions">
          <label>Version<select data-first value={on} onChange={(e) => setOn(+e.target.value)}>{list.map((x, i) => <option key={x.id} value={i}>{when(x.saved_at)}{x.reason === 'conflict' ? ' (from another device)' : ''}</option>)}</select></label>
          <Reading html={v.content} className="frame" />
          <div className="row"><button className="btn p" onClick={() => { close(); restore(v.content) }}>Restore this version</button><span className="soft">You can undo this.</span></div>
        </div>}
    </Dialog>
  )
}

export function Trash({ entries, store, close, say }: { entries: Entry[]; store: Store; close: () => void; say: Say }) {
  const [sure, setSure] = useState('')
  return <Dialog title="Trash" close={close}>
    {!entries.length && <p className="soft">The trash is empty.</p>}
    {[...entries].sort(byName).map((e) => <div className="line" key={e.id}><span className="grow"><b>{e.name || 'Untitled'}</b><small>{titleCase(e.type)}, deleted {when(e.deleted_at!)}</small></span>
      {sure === e.id ? <button className="btn d" onClick={() => void store.removeForever(e.id).then((ok) => say(ok ? 'Deleted for good' : 'Couldn’t delete it. Check your connection.'))}>Delete for good?</button>
        : <><button className="btn" onClick={() => store.edit(e.id, { deleted_at: null })}>Put back</button><button className="ib" aria-label={'Delete ' + e.name + ' for good'} onClick={() => setSure(e.id)}><Icon name="trash" /></button></>}
    </div>)}
  </Dialog>
}

export function Settings({ store, close, say, open, size, setSize, signOut, planner }: { store: Store; close: () => void; say: Say; open: (d: 'trash' | 'help') => void; size: number; setSize: (by: 1 | -1 | 0) => void; signOut: () => void; planner: string }) {
  const s = store.get(), w = s.world, entries = s.docs.map((d) => d.e), live = entries.filter((e) => !e.deleted_at)
  const [adding, setAdding] = useState(''), [sure, setSure] = useState(false), [hasKey, setHasKey] = useState(!!claudeKey.get()), [file, setFile] = useState<ReturnType<typeof planImport> & { world: { name: string; description: string } } | null>(null)
  function rename(from: string, to: string) {
    const t = to.trim().toLowerCase()
    if (!t || t === from) return
    store.editWorld({ types: [...new Set(w.types.map((x) => x === from ? t : x))] })
    for (const e of entries) if (e.type === from) store.edit(e.id, { type: t })
  }
  function addType() { const t = adding.trim().toLowerCase(); if (t && !w.types.includes(t)) store.editWorld({ types: [...w.types, t] }); setAdding('') }
  function download() {
    store.capture()
    const all = store.get().docs.map((d) => d.e).filter((e) => !e.deleted_at), url = URL.createObjectURL(new Blob([JSON.stringify(exportFile(w, all), null, 2)], { type: 'application/json' })), a = document.createElement('a')
    a.href = url; a.download = fileName(w.name); a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000)
    say(`Exported ${all.length} ${all.length === 1 ? 'entry' : 'entries'}`)
  }
  function bringIn() {
    for (const a of file!.add) store.create(a.row, a.id)
    store.editWorld({ name: w.name || file!.world.name.slice(0, 200), description: w.description || file!.world.description, types: [...new Set([...w.types, ...file!.types])] })
    say(`Imported ${file!.add.length} ${file!.add.length === 1 ? 'entry' : 'entries'}`); close()
  }
  return (
    <Dialog title="World and settings" close={close}>
      <label>World name<input data-first defaultValue={w.name} maxLength={200} onChange={(e) => store.editWorld({ name: e.target.value })} /></label>
      <label>About this world<textarea rows={4} defaultValue={w.description} maxLength={20000} placeholder="Tone, era, rules of magic. Claude reads this too." onChange={(e) => store.editWorld({ description: e.target.value })} /></label>
      <h3>Entry types</h3>
      {w.types.map((t) => { const n = entries.filter((e) => e.type === t).length; return <div className="line" key={t}><input aria-label={'Rename ' + t} defaultValue={titleCase(t)} maxLength={60} onBlur={(e) => rename(t, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /><small>{n} {n === 1 ? 'entry' : 'entries'}</small><button className="ib" aria-label={'Remove ' + t} disabled={n > 0 || w.types.length < 2} onClick={() => store.editWorld({ types: w.types.filter((x) => x !== t) })}><Icon name="x" /></button></div> })}
      <form className="line" onSubmit={(e) => { e.preventDefault(); addType() }}><input aria-label="New type" placeholder="New type, such as Faction" value={adding} maxLength={60} onChange={(e) => setAdding(e.target.value)} /><button className="btn" disabled={!adding.trim()}>Add</button></form>
      <h3>Text size</h3>
      <div className="row"><button className="btn" aria-label="Smaller text" onClick={() => setSize(-1)}>A−</button><span aria-live="polite">{size} px</span><button className="btn" aria-label="Larger text" onClick={() => setSize(1)}>A+</button></div>
      <h3>Files</h3>
      {file ? <div className="note"><p>{file.add.length ? `Add ${file.add.length} ${file.add.length === 1 ? 'entry' : 'entries'} to your world? What’s already here stays as it is.` : 'Everything in that file is already here.'}{file.skipped > 0 && file.add.length > 0 && ` ${file.skipped} already here will be skipped.`}</p><div className="row">{file.add.length > 0 && <button className="btn p" onClick={bringIn}>Import</button>}<button className="btn" onClick={() => setFile(null)}>{file.add.length ? 'Cancel' : 'OK'}</button></div></div>
        : <div className="row wrap"><button className="btn" onClick={download}>Export a copy</button><label className="btn file">Import a file<input type="file" accept=".json,application/json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const r = readFile(await f.text()); if (typeof r === 'string') say(r); else setFile({ ...planImport(r, live), world: r.world }) }} /></label></div>}
      <h3>More</h3>
      <div className="row wrap"><button className="btn" onClick={() => open('trash')}>Trash ({entries.length - live.length})</button><button className="btn" onClick={() => open('help')}>Keyboard shortcuts</button>{hasKey && <button className="btn" onClick={() => { claudeKey.forget(); setHasKey(false); say('Claude key removed from this device') }}>Remove Claude key</button>}</div>
      <div className="row wrap end"><a className="btn" href={planner}>Family planner</a><button className="btn" onClick={() => { if (s.waiting && !sure) setSure(true); else signOut() }}>{sure ? 'Sign out and lose them' : 'Sign out'}</button></div>
      {sure && <p role="alert" className="error">{s.waiting} {s.waiting === 1 ? 'change hasn’t' : 'changes haven’t'} been saved online yet.</p>}
    </Dialog>
  )
}
