// Nightly Sheet backup: what each tab contains.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missingTabs, repeats, tabs, TITLES } from '../supabase/functions/sheet-backup/tabs.ts'

const data = {
  household: { name: 'Home' },
  members: [{ id: 'a', display_name: 'Alex', color: 'sage', user_id: 'u', role: 'owner', created_at: '1' }, { id: 'k', display_name: 'Kid', color: 'teal', user_id: null, role: 'helper', created_at: '2' }],
  event_types: [{ id: 't', name: 'School', color: null, icon: 'school', position: 0 }],
  events: [{ id: 'e', title: '=HYPERLINK("x")', starts_on: '2026-12-15', ends_on: '2026-12-15', start_time: '09:00', end_time: null, member_ids: ['a', 'k'], type_id: 't', repeat_unit: 'week', repeat_every: 2, repeat_days: [2, 4], repeat_until: null, skipped: ['2026-12-29'], location: '', travel_minutes: null, guests: '', notes: '', color: null, icon: null }],
  task_lists: [{ id: 'l', name: 'Household', position: 0 }],
  tasks: [{ id: 'x', title: 'Trash', list_id: 'l', due: '2026-12-21', member_ids: ['k'], priority: 'high', repeat_unit: 'week', repeat_every: 1, repeat_days: [], repeat_from: 'due', done_at: null, done_by: null, event_id: 'e', notes: '' },
    { id: 'y', title: 'Old', list_id: 'l', due: null, member_ids: ['gone'], priority: 'low', repeat_unit: null, repeat_every: 1, repeat_days: [], done_at: '2026-12-10', done_by: 'a', event_id: null, notes: '' }],
  task_steps: [{ id: 's', task_id: 'x', title: 'Bins out', done: true, position: 0 }],
  google_events: [],
}

test('every tab is made, with a header row and readable values', () => {
  const t = Object.fromEntries(tabs(data, 'Dec 14, 2026, 9:00 PM').map((x) => [x.title, x.rows]))
  assert.deepEqual(Object.keys(t), [...TITLES])
  assert.match(t.About[1][0], /Copied Dec 14, 2026, 9:00 PM from Home/)
  assert.deepEqual(t.Events[1].slice(0, 9), ['=HYPERLINK("x")', '2026-12-15', '2026-12-15', '09:00', '', 'Alex, Kid', 'School', 'Every other week on Tue, Thu', '2026-12-29'])
  assert.deepEqual(t.Tasks[1].slice(0, 10), ['Trash', 'Household', '2026-12-21', 'Kid', 'high', 'Every week', 'Due date', '', '', '=HYPERLINK("x")'])
  assert.deepEqual(t.Tasks[2].slice(3, 9), ['(removed)', 'low', '', '', '2026-12-10', 'Alex'])
  assert.deepEqual(t.Steps[1], ['Trash', 'Bins out', 'Yes', 1])
  assert.deepEqual(t.Lists[1], ['Household', 1])
  assert.deepEqual(t.People.slice(1), [['Alex', 'sage', 'Yes', 'owner'], ['Kid', 'teal', 'No', 'helper']])
  assert.deepEqual(t['From Google'], [['Title', 'Starts', 'Ends', 'Start time', 'End time', 'Place', 'Notes', 'Link']])
  assert.equal(repeats({ repeat_unit: 'month', repeat_every: 3, repeat_days: [], repeat_until: '2027-06-01' }), 'Every 3 months, until 2027-06-01')
})

test('tabs are added once, and a new spreadsheet’s first tab is reused', () => {
  const first = missingTabs([{ sheetId: 0, title: 'Sheet1' }])
  assert.equal(first.length, TITLES.length)
  assert.deepEqual(first[0], { updateSheetProperties: { properties: { sheetId: 0, title: 'About', gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } })
  assert.deepEqual(missingTabs(TITLES.map((title, sheetId) => ({ sheetId, title }))), [])
})
