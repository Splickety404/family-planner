import { useEffect, useRef, useState } from 'react'
import type { EditorView } from 'prosemirror-view'
import { isEscape } from './bits.tsx'
import { ask, claudeKey, place, Problem, prompt, targets, tidy } from './claude.ts'
import { Reading } from './dialogs.tsx'
import { setMarks } from './editor.ts'
import type { Entry, World } from './types.ts'

/** Drafts show here, and only touch the article when they're used. */
export function AskPanel({ view, inArticle, world, entries, self, close, used }: { view: EditorView; inArticle: boolean; world: World; entries: Entry[]; self: Entry; close: () => void; used: () => void }) {
  const [options] = useState(() => targets(view.state, inArticle)), [pick, setPick] = useState(0), target = options[pick]
  const [needKey, setNeedKey] = useState(!claudeKey.get()), [draft, setDraft] = useState(''), [note, setNote] = useState<{ text: string; bad?: boolean }>({ text: '' }), [busy, setBusy] = useState(false), [words, setWords] = useState('')
  const run = useRef<AbortController | null>(null), box = useRef<HTMLTextAreaElement>(null), panel = useRef<HTMLElement>(null)
  useEffect(() => { setMarks(view, { target: target.kind === 'new' ? null : target, mentions: [] }) }, [view, target])
  useEffect(() => () => { run.current?.abort(); if (!view.isDestroyed) setMarks(view, { target: null }) }, [view])
  useEffect(() => { panel.current?.querySelector<HTMLElement>('textarea,input')?.focus() }, [needKey])

  async function go() {
    if (run.current) return run.current.abort()
    const request = words.trim(), before = draft
    if (!request) return box.current?.focus()
    const sent = prompt({ world, entries, self, doc: view.state.doc, target, draft, request }), stop = run.current = new AbortController()
    let paint = 0, latest = ''
    setBusy(true); setNote({ text: `Claude is thinking. It has this article${sent.related ? ` and ${sent.related} related ${sent.related === 1 ? 'entry' : 'entries'}` : ''}.` })
    try {
      const r = await ask(sent.text, stop.signal, (text) => { latest = text; paint ||= window.setTimeout(() => { paint = 0; if (run.current === stop) { setDraft(tidy(latest, sent.images)); setNote({ text: 'Claude is writing…' }) } }, 80) })
      clearTimeout(paint)
      if (run.current !== stop) return
      const html = tidy(r.text, sent.images)
      if (r.stop === 'stopped') { setDraft(html || before); setNote({ text: html ? 'Stopped. You can still use or change what’s here.' : 'Stopped.' }) }
      else if (r.stop === 'refusal') { setDraft(before); setNote({ text: 'Claude declined that request. Try wording it differently.', bad: true }) }
      else if (!html) { setDraft(before); setNote({ text: 'Claude sent back nothing to use. Try again with more detail.', bad: true }) }
      else { setDraft(html); setWords(''); setNote({ text: r.stop === 'max_tokens' ? 'This draft hit the length limit and may end abruptly.' : 'Draft ready. Your article hasn’t changed yet.' }) }
    } catch (e) {
      clearTimeout(paint); setDraft(before); setNote({ text: (e as Error).message, bad: true }) // never leave half a draft looking finished
      if (e instanceof Problem && e.badKey) setNeedKey(true)
    } finally { if (run.current === stop) { run.current = null; setBusy(false); box.current?.focus() } }
  }
  const use = () => { if (!draft || busy) return; const tr = place(view.state, target, draft); close(); view.dispatch(tr); used() }

  return (
    <section ref={panel} className="ask" aria-label="Ask Claude" onKeyDown={(e) => {
      if (isEscape(e)) { e.preventDefault(); e.stopPropagation(); if (run.current) run.current.abort(); else close() }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && draft) { e.preventDefault(); e.stopPropagation(); use() }
    }}>
      {needKey ? <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), k = String(f.get('key')).trim(); if (!k) return; claudeKey.set(k, !!f.get('keep')); setNote({ text: '' }); setNeedKey(false) }}>
        <p>Ask Claude uses your own API key, billed to your Anthropic account. <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Create a key</a> with a low spending limit, then paste it here.</p>
        <label>API key<input name="key" type="password" autoComplete="off" /></label>
        <label className="cb"><input type="checkbox" name="keep" defaultChecked /> Remember on this device</label>
        <p className="soft">Anyone who can use this device’s browser could read a remembered key.</p>
        {note.bad && <p role="alert" className="error">{note.text}</p>}
        <div className="row"><button className="btn p">Save key</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
      </form> : <>
        <label className="inline">Work on<select value={pick} disabled={busy} onChange={(e) => { setPick(+e.target.value); setDraft(''); setNote({ text: '' }) }}>{options.map((t, i) => <option key={i} value={i}>{t.label}</option>)}</select></label>
        {draft && <Reading html={draft} className="frame" />}
        <p className={note.bad ? 'error' : 'soft'} role="status">{note.text}</p>
        <textarea ref={box} rows={2} aria-label="Your request" value={words} readOnly={busy} placeholder={draft ? 'Ask for changes to this draft' : target.kind === 'new' ? 'What should Claude write?' : 'How should Claude change this?'} onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) void go() } }} />
        <div className="row">{draft && !busy && <button className="btn p" onClick={use}>Use draft</button>}<button className={'btn' + (draft || busy ? '' : ' p')} onClick={() => void go()}>{busy ? 'Stop' : draft ? 'Revise draft' : target.kind === 'new' ? 'Write' : 'Rewrite'}</button><button className="btn" onClick={close}>Close</button></div>
      </>}
    </section>
  )
}
