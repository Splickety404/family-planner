// Workouts kept on tasks: reading typed intervals, keeping time, and finding what was lifted last time. No screens.
import { idFrom, newId, put, set } from './changes.ts'
import { addDays, weekday } from './dates.ts'
import { exercise } from './exercises.ts'
import type { Op, Rows, Task } from './types.ts'

export type Move = { id: string; name: string; sets: number; /** As written, such as "8-12" or "as many as you can". */ reps: string; /** Seconds. */ rest: number }
export type Part = { say: string; seconds: number }
/** `plan` stays the same each time the task repeats, which is how last time is found. */
export type Workout = { kind: 'strength'; plan: string; moves: Move[] } | { kind: 'timed'; plan: string; parts: Part[] }
export type Done = [weight: number | null, reps: number]
export type WorkoutLog = { id: string; household_id: string; member_id: string; plan: string; day: string; /** By exercise id. `n` is its name then. */ sets: Record<string, { n: string; s: (Done | null)[] }> }

export const newMove = (x: Partial<Move> = {}): Move => ({ id: newId().slice(0, 8), name: '', sets: 3, reps: '8-12', rest: 90, ...x })

/* ---- strength ---- */
/** The same on every device, so a workout started on one can be finished on another. */
export const logId = (task: string, member: string) => idFrom(task + member + 'workout')
export const logged = (log: WorkoutLog | undefined, move: string) => (log?.sets[move]?.s ?? []).filter((s): s is Done => !!s)

/** What this person did last time: in this same workout if possible, otherwise the same exercise anywhere. */
export function lastTime(logs: WorkoutLog[], plan: string, move: Move, now: string): { day: string; sets: Done[] } | null {
  const name = (s: string) => exercise(s)?.name ?? s.trim().toLowerCase()
  const before = logs.filter((l) => l.id !== now).sort((a, b) => b.day.localeCompare(a.day))
  for (const l of before) if (l.plan === plan) { const sets = logged(l, move.id); if (sets.length && name(l.sets[move.id].n) === name(move.name)) return { day: l.day, sets } }
  for (const l of before) for (const [id, x] of Object.entries(l.sets)) if (name(x.n) === name(move.name)) { const sets = logged(l, id); if (sets.length) return { day: l.day, sets } }
  return null
}

/** Saves one set, or clears it with null. */
export function logSet(rows: Rows, t: Task, member: string, today: string, move: Move, at: number, done: Done | null): Op[] {
  const id = logId(t.id, member), old = rows.workout_logs.find((l) => l.id === id), s = [...(old?.sets[move.id]?.s ?? [])]
  while (s.length < at) s.push(null)
  s[at] = done
  while (s.length && !s.at(-1)) s.pop()
  const sets = { ...old?.sets, [move.id]: { n: move.name, s } }
  if (!s.length) delete sets[move.id]
  return [old ? set('workout_logs', id, { sets }) : put('workout_logs', { id, household_id: t.household_id, member_id: member, plan: t.workout!.plan, day: today, sets } satisfies WorkoutLog)]
}
export const setText = ([w, r]: Done) => w ? `${w} × ${r}` : `${r}`
/** The first number in "8-12", for filling in a first guess. */
export const firstReps = (reps: string) => +(reps.match(/\d+/)?.[0] ?? 0) || null

/* ---- timed ---- */
const UNIT: Record<string, number> = { h: 3600, m: 60, s: 1 }
/** Reads "walk 5 mins, run 3 mins" or one per line. `bad` holds anything without a time. */
export function readParts(text: string): { parts: Part[]; bad: string[] } {
  const parts: Part[] = [], bad: string[] = []
  for (const line of text.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean)) {
    let seconds = 0
    const say = line.replace(/(\d+):(\d\d)\b/g, (_, m, s) => { seconds += +m * 60 + +s; return ' ' })
      .replace(/(\d+(?:\.\d+)?)\s*-?\s*(h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)\b\.?/gi, (_, n, u) => { seconds += +n * UNIT[u[0].toLowerCase()]; return ' ' })
      .replace(/\s+(for|and)\s*$/i, '').replace(/\bfor\s*$/i, '').replace(/^[\s:–-]+|[\s:–-]+$/g, '').replace(/\s+/g, ' ')
    seconds = Math.round(seconds)
    if (!seconds || seconds > 7200) bad.push(line)
    else parts.push({ say: (say || 'Go').replace(/^./, (c) => c.toUpperCase()).slice(0, 60), seconds })
  }
  return { parts, bad }
}
export const length = (s: number) => [s >= 60 && `${Math.floor(s / 60)} min`, s % 60 && `${s % 60} sec`].filter(Boolean).join(' ') || '0 sec'
export const writeParts = (parts: Part[]) => parts.map((p) => `${p.say} ${length(p.seconds)}`).join('\n')
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
export const total = (parts: Part[]) => parts.reduce((n, p) => n + p.seconds, 0)
/** Which part it is after so many seconds, and the whole seconds left in it. */
export function partAt(parts: Part[], elapsed: number): { at: number; left: number; begins: number } {
  let begins = 0
  for (let at = 0; at < parts.length; at++) { const end = begins + parts[at].seconds; if (elapsed < end) return { at, left: Math.ceil(end - elapsed), begins }; begins = end }
  return { at: parts.length, left: 0, begins }
}
/** Commands that are a breather, shown in a calmer color. */
export const calm = (say: string) => !/incline|hill|brisk/i.test(say) && /\b(rest|walk|breathe|stretch|march|cool|warm|recover|easy)\b/i.test(say)

/** Rough minutes: 45 seconds a set, its rest, and a minute to set up each exercise. */
export const minutes = (w: Workout) => Math.round((w.kind === 'timed' ? total(w.parts) : w.moves.reduce((n, m) => n + m.sets * (45 + m.rest) + 60 - m.rest, 0)) / 60)

/* ---- the ready-made week ---- */
const move = (id: string, name: string, sets: number, reps: string, rest: number): Move => ({ id, name, sets, reps, rest })
const round = (times: number, text: string) => Array(times).fill(text).join('\n')
const WARM = 'Warm up for 5 minutes first: march in place, arm circles, then one light set of the first exercise.\n\n'
const GROW = 'Pick a weight that leaves about 2 reps in the tank. When every set reaches the top number, go up 5 lb next time.'
export const WEEK_PLAN: { day: number; title: string; notes: string; workout: Workout }[] = [
  { day: 1, title: 'Strength: squat and bench', notes: WARM + GROW, workout: { kind: 'strength', plan: 'week-mon', moves: [
    move('1', 'Barbell back squat', 4, '6-8', 120), move('2', 'Barbell bench press', 4, '6-8', 120), move('3', 'Barbell row', 3, '8-12', 90), move('4', 'Lateral raise', 3, '12-15', 60), move('5', 'Overhead triceps extension', 2, '10-12', 60)] } },
  { day: 2, title: 'Cardio and core: run intervals', notes: 'On the treadmill, then the floor. Change the speed as soon as each command changes. Slow the runs down if you can’t finish them all.', workout: { kind: 'timed', plan: 'week-tue', parts: readParts(
    ['Walk 5 min', round(6, 'Run 90 sec\nWalk 90 sec'), 'Rest 1 min', round(2, 'Plank 40 sec\nRest 20 sec\nDead bug 40 sec\nRest 20 sec\nSit-ups 40 sec\nRest 20 sec\nGlute bridge 40 sec\nRest 20 sec\nLeft side plank 30 sec\nRight side plank 30 sec\nRest 1 min'), 'Stretch 4 min'].join('\n')).parts } },
  { day: 3, title: 'Strength: deadlift and press', notes: WARM + GROW, workout: { kind: 'strength', plan: 'week-wed', moves: [
    move('1', 'Deadlift', 4, '6-8', 120), move('2', 'Dumbbell shoulder press', 4, '8-12', 90), move('3', 'Reverse lunge', 3, '8 each leg', 75), move('4', 'One-arm dumbbell row', 3, '10 each arm', 60), move('5', 'Hammer curl', 3, '10-12', 60)] } },
  { day: 4, title: 'Cardio and core: incline walk', notes: 'Easier on the joints than Tuesday. On the treadmill, then the floor. Raise the incline a little when it starts to feel easy.', workout: { kind: 'timed', plan: 'week-thu', parts: readParts(
    ['Walk 4 min', round(5, 'Incline walk 2 min\nWalk 1 min'), 'Rest 1 min', round(3, 'Mountain climbers 40 sec\nRest 20 sec\nBird dog 40 sec\nRest 20 sec\nPlank 40 sec\nRest 20 sec\nBodyweight squat 40 sec\nRest 20 sec\nGlute bridge 40 sec\nRest 20 sec'), 'Stretch 5 min'].join('\n')).parts } },
  { day: 5, title: 'Strength: hips and arms', notes: WARM + GROW, workout: { kind: 'strength', plan: 'week-fri', moves: [
    move('1', 'Barbell hip thrust', 4, '10-12', 90), move('2', 'Push-up', 3, 'As many as you can', 60), move('3', 'Romanian deadlift', 4, '8-10', 90), move('4', 'Step-up', 3, '8 each leg', 60), move('5', 'Barbell curl', 3, '10-12', 60)] } },
]
/** Five tasks that repeat weekly, the first of each on or after `start`. */
export const addWeek = (household_id: string, member: string, start: string, canHide = false): Op[] => WEEK_PLAN.map(({ day, title, notes, workout }) => put('tasks', {
  id: newId(), household_id, list_id: null, title, notes, due: addDays(start, (day - weekday(start) + 7) % 7), member_ids: [member], priority: 'medium', repeat_unit: 'week', repeat_every: 1, repeat_days: [], repeat_until: null,
  repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, workout, ...(canHide && { personal: true }) } satisfies Task))
export const nextMonday = (today: string) => addDays(today, (8 - weekday(today)) % 7)
