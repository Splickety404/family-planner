import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { monthOf } from './lib/budget.ts'
import { newId } from './lib/changes.ts'
import { todayLocal } from './lib/dates.ts'
import { Store, type Remote } from './lib/store.ts'
import type { CalEvent, GoogleEvent, Op, Rows, Task } from './lib/types.ts'
import { newMove } from './lib/workouts.ts'
import { AppContext, type AppState, type Sheet } from './ui/app.ts'
import { BankSheet } from './ui/bank.tsx'
import { Dialog } from './ui/bits.tsx'
import { ReceiptSheet } from './ui/receipts.tsx'
import { BudgetItemForm, GroupForm, ImportSheet, ItemSheet, OverflowSheet, TxForm } from './ui/budget.tsx'
import { EventForm, EventSheet, ScopeSheet } from './ui/events.tsx'
import { CardsSheet, RequestsSheet } from './ui/extras.tsx'
import { Icon } from './ui/Icon.tsx'
import { Arrivals, Landings, type Show } from './ui/arrivals.tsx'
import { LetterCall, LettersSheet, LetterView, sweethearts } from './ui/letters.tsx'
import { HolidaySheet, ListsSheet, LookSheet, PeopleSheet, TypeForm } from './ui/settings.tsx'
import { TaskForm, TaskSheet } from './ui/tasks.tsx'
import { Budget } from './views/Budget.tsx'
import { Calendar, type CalView } from './views/Calendar.tsx'
import { Home } from './views/Home.tsx'
import { More } from './views/More.tsx'
import { Tasks } from './views/Tasks.tsx'
import { WorkoutSheet } from './ui/workout.tsx'

const TABS = [['home', 'Home'], ['calendar', 'Calendar'], ['tasks', 'Tasks'], ['budget', 'Budget'], ['more', 'More']] as const
const hash = () => { const h = location.hash.slice(1); return TABS.some(([k]) => k === h) ? h : 'home' }

function useToday() {
  const [today, set] = useState(todayLocal)
  useEffect(() => { const f = () => set(todayLocal()), t = setInterval(f, 30000); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f) } }, [])
  return today
}

export function Planner({ remote, userId, signOut }: { remote: Remote; userId: string; signOut: () => void }) {
  const store = useMemo(() => new Store(remote, userId), [remote, userId])
  useEffect(() => { store.start(); const f = () => store.refreshQueue(), g = () => store.lostConnection(); addEventListener('storage', f); addEventListener('offline', g); return () => { store.stop(); removeEventListener('storage', f); removeEventListener('offline', g) } }, [store])
  const snap = useSyncExternalStore(store.subscribe, store.get), today = useToday()
  const [tab, setTab] = useState(hash), [sheet, setSheet] = useState<Sheet | null>(null), [toast, setToast] = useState<{ text: string; back?: Op[] } | null>(null)
  const [view, setView] = useState<CalView>('month'), [day, setDay] = useState(today), [list, setList] = useState(''), [month, setMonth] = useState<string | null>(null)
  // While new events land, the calendar covers the page. That page stays as it was underneath, so going back is exact.
  const [show, setShow] = useState<Show | null>(null), place = useRef(0), shown = !!show
  useLayoutEffect(() => { if (shown) { place.current = scrollY; scrollTo({ top: 0, behavior: 'instant' }); return () => scrollTo({ top: place.current, behavior: 'instant' }) } }, [shown])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { const f = () => { setTab(hash()); setSheet(null); scrollTo({ top: 0, behavior: 'instant' }) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const note = useCallback((t: { text: string; back?: Op[] }) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), 6000) }, [])
  useEffect(() => { if (snap.problem) { note({ text: snap.problem }); store.clearProblem() } }, [snap.problem, note, store])

  const me = snap.rows.members.find((m) => m.user_id === userId), home = snap.rows.households.find((h) => h.id === me?.household_id)
  if (!snap.ready) return <Plain title="Family planner">{snap.online ? <p>Opening…</p> : <><p>Can’t reach your household right now. This page will keep trying.</p><button className="btn" onClick={() => void store.sync()}>Try again</button><button className="btn" onClick={signOut}>Sign out</button></>}</Plain>
  if (!me || !home) return <Plain title="No household yet"><p>Your sign-in works, but it hasn’t been added to a household.</p><button className="btn" onClick={signOut}>Sign out</button></Plain>

  // Helpers don't see the tab. The database refuses them either way.
  const owner = me.role === 'owner', tabs = TABS.filter(([k]) => k !== 'budget' || owner), budgetMonth = month ?? [monthOf(today), home.budget_start ?? ''].sort()[1]
  const app: AppState = {
    rows: withGoogle(snap.rows), syncCalendar: () => remote.calendar?.(true), unlinkGoogle: async () => { await store.sync(); const r = await remote.unlinkGoogle?.() ?? { problem: 'This isn’t available here.' }; await store.sync(); return r }, push: remote.push, backupNow: () => remote.backup?.() ?? Promise.resolve('Backups aren’t available here.'), bank: async (action, token) => { await store.sync() /* account choices have to be saved first */; const r = await remote.bank?.(action, token) ?? { error: 'Banks aren’t available here.' }; await store.sync(); return r }, home, me, today, waiting: snap.waiting, signOut,
    people: snap.rows.members.filter((m) => m.household_id === home.id).sort((x, y) => (x.created_at ?? '').localeCompare(y.created_at ?? '') || x.display_name.localeCompare(y.display_name)),
    run: (ops, text) => { const back = store.change(ops); if (text) note({ text, back }) },
    say: (text) => note({ text }), addMany: (b) => store.addMany(b), pages: (id) => remote.pages?.(id) ?? Promise.resolve(null), open: setSheet, close: () => setSheet(null),
  }
  const add = () => setSheet(tab === 'tasks' ? { kind: 'taskForm', task: null, start: taskStart() } : tab === 'budget' ? { kind: 'tx', tx: null, month: budgetMonth } : { kind: 'add' })
  const taskStart = (): Partial<Task> => ({ ...(list === 'workouts' && { list_id: null, workout: { kind: 'strength', plan: newId(), moves: [newMove()] } }), ...(snap.rows.task_lists.some((l) => l.id === list) && { list_id: list }), ...(app.people.some((p) => p.id === list) && { member_ids: [list] }) })
  const on = tab === 'calendar' ? day : today
  const at = show ? 'calendar' : tab
  return (
    <AppContext value={app}>
      <nav id="nav" aria-label="Main" style={{ '--tabs': tabs.length, '--at': Math.max(0, tabs.findIndex(([k]) => k === at)) } as React.CSSProperties}><span className="side brand"><Icon name="house" /> Family planner</span>{tabs.map(([k, name]) => <button key={k} aria-current={at === k ? 'page' : undefined} onClick={() => { location.hash = k }}><Icon name={k === 'home' ? 'home' : k} /><span>{name}</span></button>)}</nav>
      <main>
        {(!snap.online || snap.waiting > 2) && <div className="status" role="status">{snap.online ? 'Saving…' : 'Offline. '}{!snap.online && (snap.waiting ? `${snap.waiting} ${snap.waiting === 1 ? 'change' : 'changes'} will save when you’re back.` : 'Showing your last saved copy.')}</div>}
        {show && <Calendar view="month" setView={() => {}} day={show.day} setDay={() => {}} show={show} />}
        <div style={{ display: show ? 'none' : 'contents' }}>{tab === 'home' ? <Home /> : tab === 'calendar' ? <Calendar view={view} setView={setView} day={day} setDay={setDay} /> : tab === 'tasks' ? <Tasks list={list} setList={setList} /> : tab === 'budget' && owner ? <Budget month={budgetMonth} setMonth={setMonth} /> : <More />}</div>
      </main>
      {tab !== 'more' && !show && <button id="add" onClick={add}><Icon name="plus" />Add</button>}
      <LetterCall busy={!!sheet || !!show} reading={sheet?.kind === 'letter' ? sheet.id : null} />
      <Arrivals busy={!!sheet || !!show} synced={snap.synced} start={setShow} />
      {show && <Landings show={show} setShow={setShow} />}
      {sheet && <SheetView key={JSON.stringify([sheet.kind, 'id' in sheet && sheet.id])} sheet={sheet} day={on} />}
      <div id="toast" role="status" className={toast ? 'on' : ''}><span className="grow">{toast?.text}</span>{toast?.back && toast.back.length > 0 && <button onClick={() => { store.change(toast.back!); setToast(null) }}>Undo</button>}</div>
    </AppContext>
  )
}

function SheetView({ sheet: s, day }: { sheet: Sheet; day: string }) {
  switch (s.kind) {
    case 'add': return <AddSheet day={day} />
    case 'look': return <LookSheet />
    case 'type': return <TypeForm id={s.id} />
    case 'holidays': return <HolidaySheet />
    case 'people': return <PeopleSheet />
    case 'lists': return <ListsSheet />
    case 'event': return <EventSheet id={s.id} date={s.date} />
    case 'eventForm': return <EventForm event={s.event} date={s.date} />
    case 'scope': return <ScopeSheet {...s} />
    case 'task': return <TaskSheet id={s.id} message={s.message} />
    case 'workout': return <WorkoutSheet id={s.id} />
    case 'taskForm': return <TaskForm task={s.task} start={s.start} />
    case 'budget': return <ItemSheet id={s.id} month={s.month} />
    case 'budgetItem': return <BudgetItemForm id={s.id} group={s.group} />
    case 'budgetGroup': return <GroupForm id={s.id} />
    case 'overflow': return <OverflowSheet month={s.month} />
    case 'tx': return <TxForm tx={s.tx} month={s.month} item={s.item} />
    case 'receipt': return <ReceiptSheet id={s.id} />
    case 'requests': return <RequestsSheet />
    case 'letters': return <LettersSheet />
    case 'letter': return <LetterView id={s.id} />
    case 'cards': return <CardsSheet />
    case 'bank': return <BankSheet />
    case 'import': return <ImportSheet month={s.month} />
  }
}

function AddSheet({ day }: { day: string }) {
  return <AppContext.Consumer>{(a) => <Dialog title="Add"><div className="two">
    <button className="tile" onClick={() => a.open({ kind: 'eventForm', event: null, date: day })}><Icon name="calendar" />Event</button>
    <button className="tile" onClick={() => a.open({ kind: 'taskForm', task: null, start: { due: day } })}><Icon name="tasks" />Task</button>
    {a.me.role === 'owner' && <button className="tile" onClick={() => a.open({ kind: 'tx', tx: null, month: monthOf(a.today) })}><Icon name="budget" />Transaction</button>}
    {a.me.role === 'owner' && <button className="tile" onClick={() => a.open({ kind: 'requests' })}><Icon name="edit" />App request</button>}
    {sweethearts(a).length > 0 && <button className="tile" onClick={() => a.open({ kind: 'letters' })}><Icon name="heart" />Love letter</button>}</div></Dialog>}</AppContext.Consumer>
}

const asEvent = (g: GoogleEvent): CalEvent => ({
  ...g, type_id: null, member_ids: [], color: null, icon: 'calendar', guests: '', travel_minutes: null,
  repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], remind_minutes: null, google_link: g.link || 'https://calendar.google.com',
})
/** Google's events join the app's own, read-only. Kept stable so screens don't redraw for nothing. */
const merged = new WeakMap<Rows, Rows>()
function withGoogle(rows: Rows): Rows {
  if (!rows.google_events.length) return rows
  let m = merged.get(rows)
  if (!m) merged.set(rows, m = { ...rows, events: [...rows.events, ...rows.google_events.map(asEvent)] })
  return m
}

export const Plain = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="plain"><h1>{title}</h1>{children}</div>
