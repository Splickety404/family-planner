// Made-up household for development only: open the local app with ?demo
import { apply, newId } from './changes.ts'
import { addDays, todayLocal, weekStart } from './dates.ts'
import type { Remote } from './store.ts'
import { type CalEvent, type Rows, type Step, type Task } from './types.ts'

let demoPush: 'on' | 'off' = 'off'
export function demoRemote(): Remote {
  const h = 'demo-home', A = 'alex', S = 'sam', today = todayLocal(), sun = weekStart(today), none = { repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null }
  const type = (name: string, icon: string, position: number, color: string | null = null) => ({ id: name, household_id: h, name, icon, color, position })
  const ev = (title: string, starts_on: string, x: Partial<CalEvent>): CalEvent => ({ id: newId(), household_id: h, title, starts_on, ends_on: starts_on, start_time: null, end_time: null, type_id: 'Family', member_ids: [A, S], color: null, icon: null, location: '', notes: '', guests: '', travel_minutes: null, ...none, skipped: [], remind_minutes: x.start_time ? 30 : null, ...x })
  const tk = (title: string, due: string | null, x: Partial<Task>): Task => ({ id: newId(), household_id: h, list_id: 'l1', title, notes: '', due, member_ids: [A], priority: 'medium', ...none, repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, ...x })
  const week = { repeat_unit: 'week' as const }, gift = ev('Kids gift exchange', addDays(today, 9), { start_time: '15:00', end_time: '17:00', type_id: 'Social' }), wrap = tk('Wrap presents', addDays(today, 8), { list_id: 'l2', member_ids: [A, S] })
  const step = (title: string, done: boolean, position: number): Step => ({ id: newId(), household_id: h, task_id: wrap.id, title, done, position })
  let rows: Rows = {
    households: [{ id: h, name: 'Sample household', both_color: 'gold', holidays: ['christmaseve', 'christmas', 'newyear', 'thanksgiving'], google_calendar_id: 'demo', time_zone: 'America/Chicago', google_synced_at: new Date().toISOString(), google_problem: null, google_sheet_id: 'demo', backup_at: null, backup_problem: null }],
    members: [{ id: A, household_id: h, user_id: 'demo-alex', display_name: 'Alex', color: 'sage', role: 'owner', created_at: '1' }, { id: S, household_id: h, user_id: 'demo-sam', display_name: 'Sam', color: 'blush', role: 'owner', created_at: '2' }],
    member_prefs: [{ id: A, widgets: [['next', 1], ['today', 1], ['soon', 2]] }],
    event_types: [type('Family', 'house', 0), type('School', 'school', 1), type('Work', 'briefcase', 2), type('Social', 'gift', 3), type('Pets', 'paw', 4, 'ginger')],
    events: [ev('Team planning', addDays(sun, -6), { start_time: '10:00', end_time: '11:00', member_ids: [S], type_id: 'Work', ...week }), ev('School drop-off', addDays(sun, 1), { start_time: '08:00', end_time: '08:30', member_ids: [A], type_id: 'School', ...week, repeat_days: [1, 2, 3, 4, 5] }),
      ev('Cats to the vet', addDays(sun, 3), { start_time: '08:15', end_time: '09:30', member_ids: [A], type_id: 'Pets', location: 'Corner Vet Clinic', travel_minutes: 15 }), ev('Dinner with the neighbors', addDays(sun, 5), { start_time: '18:00', end_time: '20:30', type_id: 'Social' }), ev('Weekend at the lake', addDays(sun, 6), { ends_on: addDays(sun, 8) }), gift],
    google_events: [{ id: 'g1', household_id: h, title: 'Dentist (added in Google)', starts_on: addDays(today, 2), ends_on: addDays(today, 2), start_time: '14:00', end_time: '14:45', location: '', notes: 'Cleaning', link: 'https://calendar.google.com' }],
    task_lists: [{ id: 'l1', household_id: h, name: 'Household', position: 0 }, { id: 'l2', household_id: h, name: 'Christmas To-Do', position: 1 }],
    tasks: [tk('Return library books', addDays(today, -2), { member_ids: [S] }), tk('Take out trash', today, { member_ids: [S], priority: 'high', ...week }), tk('Vacuum floors', today, { ...week, repeat_from: 'done' }), tk('Buy gift for the exchange', addDays(today, 6), { event_id: gift.id, event_date: gift.starts_on, list_id: 'l2' }), tk('Patch the hallway wall', null, { priority: 'low' }), wrap],
    task_steps: [step('Buy tape and paper', true, 0), step('Wrap the kids’ gifts', false, 1), step('Wrap family gifts', false, 2)],
  }
  const w = window as unknown as { demoOffline?: boolean }
  return {
    async fetch(t) { return w.demoOffline ? null : structuredClone(rows[t]) as unknown as Record<string, unknown>[] },
    async send(op) { if (w.demoOffline) return 'retry'; rows = apply(rows, [op]); return 'ok' },
    watch: () => () => {},
    push: {
      state: async () => demoPush, enable: async () => { demoPush = 'on'; return 'Reminders are on for this phone' },
      disable: async () => { demoPush = 'off' }, test: async () => 'Test sent. It should arrive in a few seconds.',
    },
  }
}
