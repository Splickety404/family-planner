import type { Repeat, Unit } from '../../supabase/functions/_shared/dates.ts'
import type { Line as ReceiptLine } from '../../supabase/functions/_shared/receipts.ts'
import type { Workout, WorkoutLog } from './workouts.ts'
export type { ReceiptLine, Repeat, Unit }
export type Household = { id: string; name: string; both_color: string; holidays: string[]; google_calendar_id?: string | null; time_zone?: string | null; google_synced_at?: string | null; google_problem?: string | null; google_sheet_id?: string | null; backup_at?: string | null; backup_problem?: string | null; budget_start?: string | null }
export type Member = { id: string; household_id: string; user_id: string | null; display_name: string; color: string; role: string; created_at?: string }
export type EventType = { id: string; household_id: string; name: string; icon: string; color: string | null; position: number }
export type CalEvent = Repeat & {
  id: string; household_id: string; title: string; starts_on: string; ends_on: string; start_time: string | null; end_time: string | null
  type_id: string | null; member_ids: string[]; color: string | null; icon: string | null; location: string; notes: string; guests: string
  travel_minutes: number | null; skipped: string[]; remind_minutes: number | null
  /** Both filled in by the database. */
  added_by?: string | null; created_at?: string
  /** Set only on events added in Google, which the app shows but doesn't change. */
  google_link?: string
}
export type GoogleEvent = { id: string; household_id: string; title: string; starts_on: string; ends_on: string; start_time: string | null; end_time: string | null; location: string; notes: string; link: string }
export type TaskList = { id: string; household_id: string; name: string; position: number; created_at?: string }
export type Task = Repeat & {
  id: string; household_id: string; list_id: string | null; title: string; notes: string; due: string | null; member_ids: string[]
  priority: 'low' | 'medium' | 'high'; repeat_from: 'due' | 'done'; repeat_anchor: string | null
  event_id: string | null; event_date: string | null; done_at: string | null; done_by: string | null
  /** Exercises or intervals, when the task is a workout. */
  workout?: Workout | null
  /** Only the people it's for can see it. Missing until the database is ready for this. */
  personal?: boolean
  /** Both are missing until the database is ready for them. */
  due_time?: string | null; remind_minutes?: number | null
}
export type Step = { id: string; household_id: string; task_id: string; title: string; done: boolean; position: number }
/** Budget amounts are whole cents. Months are written as their first day. */
export type Group = { id: string; household_id: string; name: string; income: boolean; position: number }
export type Item = { id: string; household_id: string; group_id: string; name: string; carries: boolean; opening: number; hidden: boolean; position: number }
export type SetMonth = { id: string; household_id: string; month: string }
export type Plan = { id: string; household_id: string; item_id: string; month: string; amount: number }
export type Move = { id: string; household_id: string; item_id: string; month: string; amount: number; made_at: string }
export type Tx = { id: string; household_id: string; item_id: string | null; month: string; date: string; merchant: string; amount: number; account: string; note: string; transfer: boolean; split_id: string | null; source: string; /** The bank hasn't finished it, so the amount can change. */ pending?: boolean; /** The bank's own words. */ bank_text?: string; /** What Claude suggests. Nothing is filed until a person agrees. */ suggested_id?: string | null }
/** `id` is the household's. No row means no bank is connected. */
export type BankLink = { id: string; household_id: string; starts_on: string; synced_at: string | null; problem: string | null }
export type BankAccount = { id: string; household_id: string; remote_key: string; bank: string; name: string; balance: number | null; balance_at: string | null; active: boolean }
/** `total` is empty until the receipt has been read. */
export type Receipt = { id: string; household_id: string; store: string; ref: string; bought_on: string | null; total: number | null; lines: ReceiptLine[]; question: string; added_at: string; sorted_at: string | null }
/** The third part is a card's color, or the page's own choices. See home.ts. */
export type Widget = [name: string, size: 1 | 2, extra?: string | Partial<import('./home.ts').Look>]
/** Something an owner would like the app to do. Claude's daily task answers. */
export type AppRequest = { id: string; household_id: string; asked_by: string | null; text: string; status: 'new' | 'question' | 'ready' | 'live' | 'declined'; reply: string; answer: string; asked_at: string }
/** Only the writer and the reader can see it. */
export type Letter = { id: string; household_id: string; from_id: string; to_id: string; text: string; paper: string; written_at: string; opened_at: string | null }
export type Prefs = { id: string; widgets: Widget[]; event_reminders?: boolean; morning_summary?: boolean; event_news?: boolean; /** Missing until the database is ready for workouts. */ workout_sound?: boolean; /** The newest event from someone else this person has been shown. */ events_seen_at?: string }

export type Tables = {
  households: Household; members: Member; member_prefs: Prefs; event_types: EventType
  events: CalEvent; google_events: GoogleEvent; task_lists: TaskList; tasks: Task; task_steps: Step
  budget_groups: Group; budget_items: Item; budget_months: SetMonth; budget_plans: Plan; budget_moves: Move; transactions: Tx; receipts: Receipt; bank_links: BankLink; bank_accounts: BankAccount; app_requests: AppRequest; love_letters: Letter; workout_logs: WorkoutLog
}
export type TableName = keyof Tables
export type Rows = { [K in TableName]: Tables[K][] }
// Parents come before children so a fresh copy never points at something missing.
export const TABLES: TableName[] = ['households', 'members', 'member_prefs', 'event_types', 'events', 'google_events', 'task_lists', 'tasks', 'task_steps',
  'budget_groups', 'budget_items', 'budget_months', 'budget_plans', 'budget_moves', 'transactions', 'receipts', 'bank_links', 'bank_accounts', 'app_requests', 'love_letters', 'workout_logs']

type Row = Record<string, unknown>
export type Op = { table: TableName; kind: 'insert' | 'update' | 'delete'; id: string; row?: Row }
