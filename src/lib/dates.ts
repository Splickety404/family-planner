// The date rules live with the server programs so the app and the reminders agree.
import type { CalEvent } from './types.ts'
export * from '../../supabase/functions/_shared/dates.ts'
export type Occurrence = { event: CalEvent; date: string }
