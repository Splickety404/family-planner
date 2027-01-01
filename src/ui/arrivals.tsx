// Events someone else added drop onto the calendar the next time the app is opened, then the person goes back to where they were.
import { useEffect, useRef, useState } from 'react'
import { beat, gap, landings, newest, unseen, type Landing } from '../lib/arrivals.ts'
import { set as change } from '../lib/changes.ts'
import { useApp } from './app.ts'

/** The first `landed` events of the list are in place. `day` picks the month on screen. */
export type Show = { list: Landing[]; landed: number; day: string }

const typing = () => !!document.activeElement?.closest('input,select,textarea,[contenteditable]')

/** Looks once each time the app is opened or returned to, as soon as it has fetched the latest. */
export function Arrivals({ busy, synced, start }: { busy: boolean; synced: number; start: (s: Show) => void }) {
  const a = useApp(), { events, member_prefs } = a.rows, me = a.me.id, opened = useRef(0), [due, setDue] = useState(false)
  useEffect(() => {
    const arrive = () => { opened.current = document.visibilityState === 'visible' ? Date.now() : 0; if (!opened.current) setDue(false) }
    arrive(); document.addEventListener('visibilitychange', arrive)
    return () => document.removeEventListener('visibilitychange', arrive)
  }, [])
  useEffect(() => {
    if (!opened.current || synced < opened.current) return
    // A slow connection: by now they're in the middle of something.
    if (synced - opened.current < 20000) setDue(true)
    opened.current = 0
  }, [synced])
  useEffect(() => {
    if (!due || busy) return
    // A moment for a love letter to go first, and for the page to be seen before it moves.
    const t = setTimeout(() => {
      setDue(false)
      const list = landings(unseen(a.rows, me))
      if (list.length && !typing()) start({ list, landed: 0, day: list[0].dates[0] })
    }, 600)
    return () => clearTimeout(t)
  }, [due, busy, events, member_prefs, me]) // eslint-disable-line
  return null
}

const IMPACT = 250
export function Landings({ show, setShow }: { show: Show; setShow: (s: Show | null) => void }) {
  const a = useApp(), { list } = show, app = useRef(a), stop = useRef(() => {})
  useEffect(() => { app.current = a })
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>(), still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const after = (ms: number, fn: () => void) => { const t = setTimeout(() => { timers.delete(t); fn() }, ms); timers.add(t) }
    const end = (seen: boolean) => {
      timers.forEach(clearTimeout); timers.clear(); setShow(null)
      const { rows, me, run } = app.current, prefs = rows.member_prefs.find((p) => p.id === me.id), at = newest(list.map((l) => l.event))
      if (seen && prefs && at > (prefs.events_seen_at ?? '')) run([change('member_prefs', prefs.id, { events_seen_at: at })])
    }
    stop.current = () => end(true)
    const bar = (l: Landing, d: string) => document.querySelector(`.month.show [data-bar="${l.event.id + d}"]`)
    const land = (i: number) => {
      if (i === list.length) return after(1500, () => end(true))
      const l = list[i], turn = i > 0 && list[i - 1].month !== l.month
      const drop = () => {
        setShow({ list, landed: i + 1, day: l.dates[0] })
        l.dates.forEach((d, n) => after(IMPACT + n * beat(l), () => {
          const el = bar(l, d), month = el?.closest('.month')
          if (!el || !month) return
          const r = el.getBoundingClientRect(), low = innerHeight - 190
          if (r.bottom > low || r.top < 20) scrollBy({ top: r.top - innerHeight / 2, behavior: still ? 'instant' : 'smooth' })
          if (!still) month.animate([{ transform: 'none' }, { transform: 'translateY(5px) rotate(.25deg)' }, { transform: 'translateY(-2px) rotate(-.15deg)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' })
        }))
        after(gap(list.length) + (l.dates.length - 1) * beat(l), () => land(i + 1))
      }
      if (turn) after(450, () => { scrollTo({ top: 0, behavior: 'instant' }); setShow({ list, landed: i, day: l.dates[0] }); after(500, drop) })
      else drop()
    }
    after(650, () => land(0))
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(true) }
    // Left partway through: it plays again next time.
    const leave = () => { if (document.visibilityState !== 'visible') end(false) }
    addEventListener('keydown', key); document.addEventListener('visibilitychange', leave)
    return () => { timers.forEach(clearTimeout); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', leave) }
  }, [list, setShow])
  const who = new Set(list.map((l) => l.event.added_by)), name = who.size === 1 ? a.people.find((p) => who.has(p.id))?.display_name : undefined
  return <button className="skip" onClick={() => stop.current()}><span role="status"><b>{list.length === 1 ? `${name ?? 'Someone'} added ${list[0].event.title}` : name ? `${name} added ${list.length} events` : `${list.length} new events`}</b><small>Tap to skip</small></span></button>
}
