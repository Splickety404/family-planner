// Turns the household's data into readable spreadsheet tabs. No network or database here.

type Row = Record<string, unknown>
export type Data = {
  household: { name: string }
  members: Row[]; event_types: Row[]; events: Row[]; task_lists: Row[]; tasks: Row[]; task_steps: Row[]; google_events: Row[]
}
export type Tab = { title: string; rows: (string | number)[][] }
export const TITLES = ['About', 'Events', 'Tasks', 'Steps', 'Lists', 'People', 'Event types', 'From Google'] as const

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const s = (v: unknown) => v == null ? '' : String(v)
const list = (v: unknown) => Array.isArray(v) ? v : []

export function repeats(r: Row): string {
  if (!r.repeat_unit) return ''
  const n = Number(r.repeat_every) || 1, unit = s(r.repeat_unit), days = list(r.repeat_days).map((d) => DAYS[Number(d)])
  return (n === 1 ? `Every ${unit}` : n === 2 ? `Every other ${unit}` : `Every ${n} ${unit}s`) + (days.length ? ' on ' + days.join(', ') : '') + (r.repeat_until ? `, until ${s(r.repeat_until)}` : '')
}

const by = <T extends Row>(rows: T[], ...keys: string[]) => [...rows].sort((a, b) => { for (const k of keys) { const c = s(a[k]).localeCompare(s(b[k])); if (c) return c } return 0 })

export function tabs(d: Data, made: string): Tab[] {
  const person = new Map(d.members.map((m) => [m.id, s(m.display_name)])), type = new Map(d.event_types.map((t) => [t.id, s(t.name)]))
  const listName = new Map(d.task_lists.map((l) => [l.id, s(l.name)])), task = new Map(d.tasks.map((t) => [t.id, s(t.title)])), event = new Map(d.events.map((e) => [e.id, s(e.title)]))
  const who = (ids: unknown) => list(ids).map((id) => person.get(id) ?? '(removed)').join(', ')
  return [
    { title: 'About', rows: [['Family planner backup'], [`Copied ${made} from ${d.household.name}.`], ['This is a copy. Changes made here don’t reach the app, and are replaced at the next backup.'],
      [], ['Tab', 'Rows'], ...([['Events', d.events], ['Tasks', d.tasks], ['Steps', d.task_steps], ['Lists', d.task_lists], ['People', d.members], ['Event types', d.event_types], ['From Google', d.google_events]] as const).map(([t, r]) => [t, r.length])] },
    { title: 'Events', rows: [['Title', 'Starts', 'Ends', 'Start time', 'End time', 'Who', 'Type', 'Repeats', 'Skipped dates', 'Place', 'Travel minutes', 'Guests', 'Notes', 'Color', 'Symbol', 'ID'],
      ...by(d.events, 'starts_on', 'start_time', 'title').map((e) => [s(e.title), s(e.starts_on), s(e.ends_on), s(e.start_time), s(e.end_time), who(e.member_ids), type.get(e.type_id) ?? '', repeats(e), list(e.skipped).join(', '), s(e.location), s(e.travel_minutes), s(e.guests), s(e.notes), s(e.color), s(e.icon), s(e.id)])] },
    { title: 'Tasks', rows: [['Task', 'List', 'Due', 'Who', 'Priority', 'Repeats', 'Counts from', 'Done on', 'Done by', 'For event', 'Notes', 'ID'],
      ...by(d.tasks, 'done_at', 'due', 'title').map((t) => [s(t.title), listName.get(t.list_id) ?? '', s(t.due), who(t.member_ids), s(t.priority), repeats(t), t.repeat_unit ? (t.repeat_from === 'done' ? 'Finishing' : 'Due date') : '',
        s(t.done_at).slice(0, 10), person.get(t.done_by) ?? '', event.get(t.event_id) ?? '', s(t.notes), s(t.id)])] },
    { title: 'Steps', rows: [['Task', 'Step', 'Done', 'Order'], ...by(d.task_steps, 'task_id', 'position').map((x) => [task.get(x.task_id) ?? '', s(x.title), x.done ? 'Yes' : 'No', Number(x.position) + 1])] },
    { title: 'Lists', rows: [['List', 'Open tasks'], ...by(d.task_lists, 'position').map((l) => [s(l.name), d.tasks.filter((t) => t.list_id === l.id && !t.done_at).length])] },
    { title: 'People', rows: [['Name', 'Color', 'Signs in', 'Role'], ...by(d.members, 'created_at').map((m) => [s(m.display_name), s(m.color), m.user_id ? 'Yes' : 'No', s(m.role)])] },
    { title: 'Event types', rows: [['Type', 'Color', 'Symbol'], ...by(d.event_types, 'position').map((t) => [s(t.name), s(t.color) || 'Matches the person', s(t.icon)])] },
    { title: 'From Google', rows: [['Title', 'Starts', 'Ends', 'Start time', 'End time', 'Place', 'Notes', 'Link'], ...by(d.google_events, 'starts_on', 'start_time').map((g) => [s(g.title), s(g.starts_on), s(g.ends_on), s(g.start_time), s(g.end_time), s(g.location), s(g.notes), s(g.link)])] },
  ]
}

/** What to change so every tab exists. A new spreadsheet's first tab becomes About. */
export function missingTabs(existing: { sheetId: number; title: string }[]): Row[] {
  const have = new Set(existing.map((x) => x.title)), out: Row[] = []
  const blank = existing.find((x) => /^Sheet1$|^Feuille 1$|^Hoja 1$/.test(x.title))
  for (const title of TITLES) {
    if (have.has(title)) continue
    if (title === 'About' && blank) { out.push({ updateSheetProperties: { properties: { sheetId: blank.sheetId, title, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } }); continue }
    out.push({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })
  }
  return out
}

export function explain(status: number, robot: string): string {
  if (status === 404) return `The backup Sheet couldn’t be found. In Google Sheets, check it is shared with ${robot}.`
  if (status === 403) return `The backup Sheet is shared, but not for editing. Share it with ${robot} as an Editor.`
  if (status === 401) return 'Google didn’t accept the robot’s key. It may need a new key in Supabase.'
  return `Google Sheets had a problem (${status}). The next backup will try again.`
}
