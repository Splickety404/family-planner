import { createContext, useContext, type CSSProperties } from 'react'
import { fmtTime, shortDate } from '../lib/dates.ts'
import type { CalEvent, Household, Member, Op, Rows, Task, Tx } from '../lib/types.ts'

export type Sheet =
  | { kind: 'add' } | { kind: 'look' } | { kind: 'holidays' } | { kind: 'lists' }
  | { kind: 'type'; id: string | null } | { kind: 'people' }
  | { kind: 'event'; id: string; date: string }
  | { kind: 'eventForm'; event: CalEvent | null; date: string }
  | { kind: 'scope'; event: CalEvent; date: string; edited: (Partial<CalEvent> & { starts_on: string; ends_on: string }) | null }
  | { kind: 'task'; id: string; message?: string } | { kind: 'workout'; id: string }
  | { kind: 'taskForm'; task: Task | null; start?: Partial<Task> }
  | { kind: 'budget'; id: string; month: string } | { kind: 'budgetItem'; id: string | null; group?: string } | { kind: 'budgetGroup'; id: string | null }
  | { kind: 'overflow'; month: string } | { kind: 'tx'; tx: Tx | null; month: string; item?: string } | { kind: 'import'; month: string }
  | { kind: 'receipt'; id: string } | { kind: 'bank' } | { kind: 'requests' } | { kind: 'cards' } | { kind: 'letters' } | { kind: 'letter'; id: string }

export type AppState = {
  rows: Rows; home: Household; me: Member; people: Member[]; today: string
  /** Makes the changes now, shows a message, and offers Undo. */
  run: (ops: Op[], message?: string) => void
  say: (message: string) => void
  open: (s: Sheet) => void
  close: () => void
  signOut: () => void
  waiting: number
  syncCalendar: () => void
  unlinkGoogle: () => Promise<import('../lib/store.ts').Unlinked>
  /** Saves an import. False = it stopped partway, and can be repeated. */
  addMany: (batches: [import('../lib/store.ts').Batch, object[]][]) => Promise<boolean>
  pages: (receipt: string) => Promise<string[] | null>
  backupNow: () => Promise<string>
  /** Connects, checks or disconnects the banks, then shows what changed. */
  bank: (action: 'connect' | 'check' | 'disconnect', token?: string) => Promise<{ result?: string; error?: string }>
  push?: import('../lib/store.ts').Push
}
export const AppContext = createContext<AppState>(null!)
export const useApp = () => useContext(AppContext)

export const COLORS: Record<string, [name: string, dark: string, light: string, bright?: string]> = {
  sage: ['Sage', '#5c7556', '#dde6d6'], blush: ['Blush', '#a85f58', '#f4ddd7'], gold: ['Yellow', '#755600', '#ffe58a', '#f2b90d'],
  sky: ['Sky', '#4c6f8a', '#d8e5ed'], lavender: ['Lavender', '#75628f', '#e5deee'], plum: ['Plum', '#8a4f6d', '#f0dae4'],
  teal: ['Teal', '#3f7672', '#d3e6e3'], ginger: ['Ginger', '#a0562f', '#f6dfcd'], stone: ['Stone', '#6a6055', '#e8e1d6'],
  cherry: ['Cherry', '#a32822', '#fad0cb', '#cf3a32'], rose: ['Rose', '#a8316a', '#fbd3e4', '#e0578f'], olive: ['Olive', '#5f6318', '#e9ecb9', '#8f9626'],
  emerald: ['Emerald', '#12694a', '#c0ecd8', '#1c9c6c'], navy: ['Navy', '#2c4478', '#ccd7f0'], cocoa: ['Cocoa', '#6a432c', '#e6d0c0'],
}
/** `--c` is dark enough for words. `--dot` is for solid marks, where a dark yellow would look brown. */
export const tint = (color: string | null | undefined): CSSProperties => {
  const [, c, t, dot = c] = COLORS[color ?? ''] ?? COLORS.stone
  return { '--c': c, '--tint': t, '--dot': dot } as CSSProperties
}
export const peopleColor = (a: Pick<AppState, 'people' | 'home'>, ids: string[]) =>
  ids.length > 1 ? a.home.both_color : a.people.find((p) => p.id === ids[0])?.color ?? 'stone'
export const typeOf = (a: Pick<AppState, 'rows'>, e: CalEvent) => a.rows.event_types.find((t) => t.id === e.type_id)
export const eventColor = (a: AppState, e: CalEvent) => e.color ?? typeOf(a, e)?.color ?? peopleColor(a, e.member_ids)
export const eventIcon = (a: AppState, e: CalEvent) => e.icon ?? typeOf(a, e)?.icon ?? 'star'
export const names = (a: AppState, ids: string[]) => {
  const n = a.people.filter((p) => ids.includes(p.id)).map((p) => p.display_name)
  return n.length ? n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' and ' + n.at(-1) : 'Anyone'
}
/** Tasks with a time first, in order, then the rest as they were. */
export const byTime = (x: Task, y: Task) => (x.due_time ?? '99').localeCompare(y.due_time ?? '99')
export const dueText = (t: Task, today: string) => shortDate(t.due!, today) + (t.due_time ? ` at ${fmtTime(t.due_time)}` : '')
/** The database step for task times has been run. */
export const canTime = (a: Pick<AppState, 'rows'>) => a.rows.tasks.some((t) => t.due_time !== undefined)
export const byPlace = <T extends { position: number; id: string }>(list: T[]) => [...list].sort((x, y) => x.position - y.position || x.id.localeCompare(y.id))
