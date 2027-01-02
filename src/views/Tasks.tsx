import { useState } from 'react'
import { addDays, weekStart } from '../lib/dates.ts'
import type { Task } from '../lib/types.ts'
import { byPlace, byTime, useApp } from '../ui/app.ts'
import { Chip, TaskRow, Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'
import { WeekPlan, workoutsReady } from '../ui/workout.tsx'

export function Tasks({ list, setList }: { list: string; setList: (l: string) => void }) {
  const a = useApp(), lists = byPlace(a.rows.task_lists), { today } = a, [limit, setLimit] = useState(50)
  const workouts = workoutsReady(a) || a.rows.tasks.some((t) => t.workout), current = list === 'done' || (list === 'workouts' && workouts) || a.people.some((p) => p.id === list) || lists.some((l) => l.id === list) ? list : lists[0]?.id ?? 'done'
  const order = { high: 0, medium: 1, low: 2 }
  const tasks = a.rows.tasks.filter((t) => current === 'done' ? t.done_at : !t.done_at && (current === 'workouts' ? t.workout : t.member_ids.includes(current) || t.list_id === current || (!t.list_id && !t.workout && current === lists[0]?.id)))
    .sort((x, y) => current === 'done' ? y.done_at!.localeCompare(x.done_at!) : (x.due ?? '9').localeCompare(y.due ?? '9') || byTime(x, y) || order[x.priority] - order[y.priority] || x.title.localeCompare(y.title))
  const sat = addDays(weekStart(today), 6)
  const groups: [string, (t: Task) => boolean][] = current === 'done' ? [['Finished', () => true]] : [['Overdue', (t) => !!t.due && t.due < today], ['Today', (t) => t.due === today], ['Later this week', (t) => !!t.due && t.due > today && t.due <= sat], ['After that', (t) => !!t.due && t.due > sat], ['No date', (t) => !t.due]]
  const people = [a.me, ...a.people.filter((p) => p.id !== a.me.id)]
  return <>
    <Top title="Tasks" />
    <div className="chips">{lists.slice(0, 1).map((l) => <Chip key={l.id} on={current === l.id} pick={() => setList(l.id)}>{l.name}</Chip>)}{workouts && <Chip on={current === 'workouts'} pick={() => setList('workouts')}><Icon name="weight" />Workouts</Chip>}{people.map((p) => <Chip key={p.id} on={current === p.id} pick={() => setList(p.id)}>{p.id === a.me.id ? 'My tasks' : p.display_name + '’s tasks'}</Chip>)}{lists.slice(1).map((l) => <Chip key={l.id} on={current === l.id} pick={() => setList(l.id)}>{l.name}</Chip>)}<Chip on={current === 'done'} pick={() => setList('done')}>Completed</Chip><button className="chip" onClick={() => a.open({ kind: 'lists' })}><Icon name="plus" /> Lists</button></div>
    <div className="tl">{groups.map(([name, test]) => { const g = tasks.filter(test); return g.length > 0 && <section className="sec" key={name}><h2 className={name === 'Overdue' ? 'red' : ''}>{name}</h2><div className="items">{g.slice(0, current === 'done' ? limit : undefined).map((t) => <TaskRow key={t.id} t={t} showDue={name !== 'Today' && current !== 'done'} />)}</div></section> })}
      {current === 'done' && tasks.length > limit && <button className="btn" style={{ marginTop: 12 }} onClick={() => setLimit(limit + 50)}>Show more</button>}
      {!tasks.length && <div className="card empty" style={{ marginTop: 16 }}>{current === 'done' ? 'Finished tasks will appear here.' : current === 'workouts' ? 'No workouts yet. Use Add to make your own, or start with this plan.' : 'Nothing here yet. Use Add to create a task.'}</div>}
      {current === 'workouts' && workoutsReady(a) && <WeekPlan />}</div>
  </>
}
