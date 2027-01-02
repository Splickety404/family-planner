// Made-up household for development only: open the local app with ?demo
import { addMonths, monthOf } from './budget.ts'
import { apply, newId, put } from './changes.ts'
import { addDays, todayLocal, weekStart } from './dates.ts'
import type { Remote } from './store.ts'
import type { CalEvent, Item, Rows, Step, Task, Tx } from './types.ts'

let demoPush: 'on' | 'off' = 'off'
export function demoRemote(): Remote {
  const h = 'demo-home', A = 'alex', S = 'sam', today = todayLocal(), sun = weekStart(today), none = { repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null }
  const type = (name: string, icon: string, position: number, color: string | null = null) => ({ id: name, household_id: h, name, icon, color, position })
  const ev = (title: string, starts_on: string, x: Partial<CalEvent>): CalEvent => ({ id: newId(), household_id: h, title, starts_on, ends_on: starts_on, start_time: null, end_time: null, type_id: 'Family', member_ids: [A, S], color: null, icon: null, location: '', notes: '', guests: '', travel_minutes: null, ...none, skipped: [], remind_minutes: x.start_time ? 30 : null, ...x })
  const tk = (title: string, due: string | null, x: Partial<Task>): Task => ({ id: newId(), household_id: h, list_id: 'l1', title, notes: '', due, member_ids: [A], priority: 'medium', ...none, repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, personal: false, due_time: null, remind_minutes: null, ...x })
  const week = { repeat_unit: 'week' as const }, gift = ev('Kids gift exchange', addDays(today, 9), { start_time: '15:00', end_time: '17:00', type_id: 'Social' }), wrap = tk('Wrap presents', addDays(today, 8), { list_id: 'l2', member_ids: [A, S] })
  const step = (title: string, done: boolean, position: number): Step => ({ id: newId(), household_id: h, task_id: wrap.id, title, done, position })
  const m = monthOf(today), last = addMonths(m, -1), g = (id: string, position: number, income = false) => ({ id, household_id: h, name: id, income, position })
  const it = (id: string, group_id: string, position: number, x: Partial<Item> = {}): Item => ({ id, household_id: h, group_id, name: id, carries: false, opening: 0, hidden: false, position, ...x })
  const pl = (item_id: string, amount: number) => [last, m].map((month) => ({ id: newId(), household_id: h, item_id, month, amount }))
  const buy = (merchant: string, item_id: string | null, amount: number, month = m, x: Partial<Tx> = {}): Tx => ({ id: newId(), household_id: h, item_id, month, date: month, merchant, amount, account: 'Everyday Card', note: '', transfer: false, split_id: null, source: 'app', ...x })
  const pictures = new Map<string, string[]>()
  let rows: Rows = {
    households: [{ id: h, name: 'Sample household', both_color: 'gold', holidays: ['christmaseve', 'christmas', 'newyear', 'thanksgiving'], google_calendar_id: 'demo', time_zone: 'America/Chicago', google_synced_at: new Date().toISOString(), google_problem: null, google_sheet_id: 'demo', backup_at: null, backup_problem: null, budget_start: last }],
    members: [{ id: A, household_id: h, user_id: 'demo-alex', display_name: 'Alex', color: 'sage', role: 'owner', created_at: '1' }, { id: S, household_id: h, user_id: 'demo-sam', display_name: 'Sam', color: 'blush', role: 'owner', created_at: '2' }],
    member_prefs: [{ id: A, workout_sound: true, widgets: [['next', 1], ['today', 1], ['soon', 2]] }],
    event_types: [type('Family', 'house', 0), type('School', 'school', 1), type('Work', 'briefcase', 2), type('Social', 'gift', 3), type('Pets', 'paw', 4, 'ginger'), type('Birthday', 'cake', 5, 'gold')],
    events: [ev('Team planning', addDays(sun, -6), { start_time: '10:00', end_time: '11:00', member_ids: [S], type_id: 'Work', ...week }), ev('School drop-off', addDays(sun, 1), { start_time: '08:00', end_time: '08:30', member_ids: [A], type_id: 'School', ...week, repeat_days: [1, 2, 3, 4, 5] }),
      ev('Cats to the vet', addDays(sun, 3), { start_time: '08:15', end_time: '09:30', member_ids: [A], type_id: 'Pets', location: 'Corner Vet Clinic', travel_minutes: 15 }), ev('Dinner with the neighbors', addDays(sun, 5), { start_time: '18:00', end_time: '20:30', type_id: 'Social' }), ev('Weekend at the lake', addDays(sun, 6), { ends_on: addDays(sun, 8) }), gift],
    google_events: [{ id: 'g1', household_id: h, title: 'Dentist (added in Google)', starts_on: addDays(today, 2), ends_on: addDays(today, 2), start_time: '14:00', end_time: '14:45', location: '', notes: 'Cleaning', link: 'https://calendar.google.com' }],
    task_lists: [{ id: 'l1', household_id: h, name: 'Household', position: 0 }, { id: 'l2', household_id: h, name: 'Christmas To-Do', position: 1 }],
    tasks: [tk('Return library books', addDays(today, -2), { member_ids: [S] }), tk('Take out trash', today, { member_ids: [S], priority: 'high', ...week }), tk('Vacuum floors', today, { ...week, repeat_from: 'done' }), tk('Buy gift for the exchange', addDays(today, 6), { event_id: gift.id, event_date: gift.starts_on, list_id: 'l2' }), tk('Patch the hallway wall', null, { priority: 'low' }), wrap],
    budget_groups: [g('Income', 0, true), g('Food', 1), g('Household', 2), g('Savings', 3)],
    budget_items: [it('Alex pay', 'Income', 0), it('Sam pay', 'Income', 1), it('Groceries', 'Food', 0), it('Takeout', 'Food', 1), it('Mortgage', 'Household', 0), it('Gas', 'Household', 1), it('Emergency fund', 'Savings', 0, { carries: true, opening: 250000 }), it('Gifts', 'Savings', 1, { carries: true, opening: 4000 })],
    budget_months: [],
    budget_plans: [...pl('Alex pay', 320000), ...pl('Sam pay', 280000), ...pl('Groceries', 70000), ...pl('Takeout', 15000), ...pl('Mortgage', 180000), ...pl('Gas', 20000), ...pl('Emergency fund', 50000), ...pl('Gifts', 10000)],
    budget_moves: [{ id: newId(), household_id: h, item_id: 'Emergency fund', month: last, amount: 200000, made_at: last }],
    transactions: [buy('Work', 'Alex pay', 320000, last), buy('Clinic', 'Sam pay', 280000, last), buy('Corner Market', 'Groceries', -64000, last), buy('Home Bank', 'Mortgage', -180000, last), buy('Work', 'Alex pay', 160000), buy('Clinic', 'Sam pay', 280000), buy('Home Bank', 'Mortgage', -180000), buy('Corner Market', 'Groceries', -41250), buy('Corner Market', 'Groceries', -12000), buy('Noodle House', 'Takeout', -18940), buy('Toy Shop', 'Gifts', -31000), buy('Fuel Stop', 'Gas', -9600), buy('Hardware Store', null, -4275), buy('Card payment', null, -50000, m, { transfer: true })],
    receipts: [{ id: 'rc', household_id: h, store: 'Corner Market', ref: '77', bought_on: m, total: 41250, question: '', added_at: m, sorted_at: null, lines: [{ name: 'Weekly groceries', code: '1', amount: 38000, item_id: 'Groceries' }, { name: 'Birthday puzzle', code: '2', amount: 3250, item_id: null }] }],
    bank_links: [], bank_accounts: [], app_requests: [{ id: 'rq', household_id: h, asked_by: S, text: 'Show birthdays in their own color', status: 'question', reply: 'Should this apply to everyone’s calendar, or only yours?', answer: '', asked_at: new Date().toISOString() }],
    workout_logs: [],
    love_letters: [{ id: 'lv', household_id: h, from_id: S, to_id: A, text: 'Thank you for making the coffee this morning, and every morning.\n\nYou make our little house feel like home.', paper: 'blush', written_at: new Date().toISOString(), opened_at: null }],
    task_steps: [step('Buy tape and paper', true, 0), step('Wrap the kids’ gifts', false, 1), step('Wrap family gifts', false, 2)],
  }
  // ?demo&news: Sam has just added a few events.
  if (new URLSearchParams(location.search).has('news')) {
    const by = { added_by: S, created_at: new Date().toISOString(), member_ids: [S] }, next = addMonths(m, 1)
    rows.member_prefs[0].events_seen_at = '2000'
    rows.events.push(ev('Movie night', addDays(m, 15), { ...by, start_time: '19:00', type_id: 'Social' }), ev('Piano lesson', addDays(m, 5), { ...by, start_time: '16:00', type_id: 'School', ...week }), ev('Grandma visits', addDays(next, 11), { ...by, ends_on: addDays(next, 15), type_id: 'Birthday' }))
  }
  const w = window as unknown as { demoOffline?: boolean }
  return {
    async fetch(t) { return w.demoOffline ? null : structuredClone(rows[t]) as unknown as Record<string, unknown>[] },
    async send(op) { if (w.demoOffline) return 'retry'; rows = apply(rows, [op]); return 'ok' },
    async bank(action, token) {
      const link = { id: h, household_id: h, starts_on: m, synced_at: null, problem: null }, now = new Date().toISOString()
      if (action === 'connect') {
        if (token !== 'demo') return { error: 'That isn’t a SimpleFIN setup token. Copy the whole token and try again.' }
        rows = { ...rows, bank_links: [link], bank_accounts: [['b1', 'Sample Bank', 'Checking 11', 241055], ['b2', 'Sample Bank', 'Everyday Card', -61240], ['b3', 'Other Bank', 'Savings 22', 900000]].map(([id, bank, name, balance]) => ({ id, household_id: h, remote_key: id, bank, name, balance, balance_at: now, active: false }) as Rows['bank_accounts'][number]) }
        return { result: 'Choose which accounts to bring in.' }
      }
      if (action === 'disconnect') { rows = { ...rows, bank_links: [] }; return { result: 'Banks disconnected' } }
      const first = !rows.transactions.some((t) => t.source === 'bank'), bank = { source: 'bank', date: today }
      if (first) rows = { ...rows, transactions: [...rows.transactions, buy('Corner Market 0042', null, -5210, m, { ...bank, bank_text: 'CORNER MARKET 0042' }), buy('Bright Toys', null, -2399, m, { ...bank, bank_text: 'BRIGHT TOYS LLC', suggested_id: 'Gifts' }), buy('Mystery Shop', null, -1200, m, { ...bank, pending: true, bank_text: 'MYS SHOP 1' }), buy('Card Payment', null, -30000, m, { ...bank, transfer: true })] }
      rows = { ...rows, bank_links: rows.bank_links.map((l) => ({ ...l, synced_at: now })) }
      return { result: first ? '3 new transactions' : 'Nothing new from the bank' }
    },
    async unlinkGoogle() {
      const own = rows.google_events.map(({ link: _, ...g }) => ev(g.title, g.starts_on, { ...g, id: newId(), type_id: null, member_ids: [], remind_minutes: null }))
      rows = { ...rows, events: [...rows.events, ...own], google_events: [], households: rows.households.map((x) => ({ ...x, google_calendar_id: null })) }
      return { unlinked: true, kept: own.length, ends: [] }
    },
    async pages(id) { return pictures.get(id) ?? null },
    async addMany(t, list) { if (w.demoOffline) return false; if (t === 'receipt_files') { for (const f of list as { id: string; pages: string[] }[]) pictures.set(f.id, f.pages); return true } rows = apply(rows, (list as { id: string }[]).map((r) => put(t, r))); return true },
    watch: () => () => {},
    push: {
      state: async () => demoPush, enable: async () => { demoPush = 'on'; return 'Reminders are on for this phone' },
      disable: async () => { demoPush = 'off' }, test: async () => 'Test sent. It should arrive in a few seconds.',
    },
  }
}
