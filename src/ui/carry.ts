import { useEffect, useRef, type PointerEvent as Press } from 'react'
import { daysBetween, fmt, fmtTime, minusMinutes } from '../lib/dates.ts'

type Held = { el: HTMLElement; x: number; y: number; dx: number; dy: number; from: string; touch: boolean; frame: number; ghost?: HTMLElement; label?: HTMLElement; to?: Landing; timer?: ReturnType<typeof setTimeout>; end: () => void }
type Landing = { day: string; time?: string }

/**
 * Picking up an event and dropping it on another day or time. A mouse drags straight away; a finger holds first,
 * so scrolling still works. Events carry data-ev (and data-on, the day it began). Anything with data-day is a place
 * to drop; if it also has data-from, the hour at its top, where it lands sets the time.
 */
export function useCarry(hour: number, drop: (id: string, date: string, shift: number, time?: string) => void) {
  const box = useRef<HTMLDivElement>(null), held = useRef<Held | null>(null), latest = useRef(drop)
  latest.current = drop
  const place = (x: number, y: number) => document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.day && !!box.current?.contains(el))
  const unmark = () => box.current?.querySelectorAll('.aim').forEach((el) => el.classList.remove('aim'))

  function aim(h: Held) {
    const el = place(h.x, h.y)
    unmark()
    h.to = undefined
    if (el) {
      h.to = { day: el.dataset.day! }; el.classList.add('aim')
      if (el.dataset.from && h.el.dataset.time) {
        const top = (h.y - h.dy - el.getBoundingClientRect().top) / hour * 60 + +el.dataset.from * 60
        h.to.time = minusMinutes('00:00', -Math.min(1425, Math.max(0, Math.round(top / 15) * 15)))
      }
    }
    h.label!.textContent = h.to ? fmt(h.to.day, { weekday: 'short', month: 'short', day: 'numeric' }) + (h.to.time ? `, ${fmtTime(h.to.time)}` : '') : 'Let go to leave it'
  }
  function lift(h: Held) {
    const r = h.el.getBoundingClientRect(), ghost = document.createElement('div'), name = document.createElement('b'), label = document.createElement('span')
    h.dy = h.y - r.top; h.dx = Math.min(h.x - r.left, 90)
    ghost.className = 'carried k'; ghost.setAttribute('aria-hidden', 'true'); ghost.style.cssText = h.el.style.cssText.replace(/(^|;)\s*(top|left|width|height|grid[\w-]*):[^;]*/g, '')
    name.textContent = h.el.dataset.name ?? ''; ghost.append(name, label)
    document.body.append(ghost); h.ghost = ghost; h.label = label
    h.el.classList.add('lifted'); document.documentElement.classList.add('dragging')
    if (h.touch) navigator.vibrate?.(10)
    const move = () => {
      // A finger would cover it, so it floats above.
      ghost.style.transform = `translate(${Math.max(6, Math.min(innerWidth - ghost.offsetWidth - 6, h.x - h.dx))}px,${h.y - (h.touch ? ghost.offsetHeight + 26 : Math.min(h.dy, 30))}px)`
      const edge = 80, by = h.y < edge ? h.y - edge : h.y > innerHeight - edge ? h.y - innerHeight + edge : 0
      if (by) scrollBy(0, by / 6)
      const wide = box.current?.querySelector<HTMLElement>('.scroll')
      if (wide && wide.scrollWidth > wide.clientWidth) { const w = wide.getBoundingClientRect(), side = h.x < w.left + 36 ? -6 : h.x > w.right - 36 ? 6 : 0; if (side) wide.scrollLeft += side }
      aim(h); h.frame = requestAnimationFrame(move)
    }
    move()
  }
  function finish(keep: boolean) {
    const h = held.current
    if (!h) return
    if (keep && h.ghost) aim(h) // a quick drop can come before the next frame
    held.current = null
    clearTimeout(h.timer); cancelAnimationFrame(h.frame); h.end()
    if (!h.ghost) return
    h.ghost.remove(); h.el.classList.remove('lifted'); unmark(); document.documentElement.classList.remove('dragging')
    // Letting go also counts as a click, which would open the event.
    const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault() }
    addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true), 300)
    if (!keep || !h.to) return
    const shift = daysBetween(h.from, h.to.day), time = h.to.time === h.el.dataset.time ? undefined : h.to.time
    if (shift || time) latest.current(h.el.dataset.ev!, h.el.dataset.on!, shift, time)
  }

  const onPointerDown = (e: Press<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-ev]')
    if (!el || e.button || !e.isPrimary || held.current) return
    // The day it was picked up by, so a long event can be held anywhere along its length.
    const from = place(e.clientX, e.clientY)?.dataset.day
    if (!from) return
    const pointer = e.pointerId, touch = e.pointerType !== 'mouse'
    const moved = (m: PointerEvent) => {
      const h = held.current
      if (!h || m.pointerId !== pointer) return
      const far = Math.hypot(m.clientX - h.x, m.clientY - h.y)
      if (h.ghost) { h.x = m.clientX; h.y = m.clientY } else if (touch) { if (far > 8) finish(false) } else if (far > 5) { lift(h); h.x = m.clientX; h.y = m.clientY }
    }
    const up = (m: PointerEvent) => { if (m.pointerId === pointer) finish(true) }, stop = (m: PointerEvent) => { if (m.pointerId === pointer) finish(false) }
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape' && held.current?.ghost) { k.preventDefault(); finish(false) } }, away = () => finish(false)
    addEventListener('pointermove', moved); addEventListener('pointerup', up); addEventListener('pointercancel', stop); addEventListener('keydown', key); addEventListener('blur', away)
    const h: Held = held.current = { el, from, x: e.clientX, y: e.clientY, touch, dx: 0, dy: 0, frame: 0, end: () => { removeEventListener('pointermove', moved); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', key); removeEventListener('blur', away) } }
    if (touch) h.timer = setTimeout(() => { if (held.current === h) lift(h) }, 350)
  }

  useEffect(() => {
    const el = box.current!
    // Once an event is lifted, the finger moves it instead of the page. Holding shouldn't open a menu either.
    const still = (e: Event) => { if (held.current?.ghost && e.cancelable) e.preventDefault() }, menu = (e: Event) => { if (held.current?.touch) e.preventDefault() }
    el.addEventListener('touchmove', still, { passive: false }); el.addEventListener('contextmenu', menu)
    return () => { el.removeEventListener('touchmove', still); el.removeEventListener('contextmenu', menu); finish(false) }
  }, [])
  return { box, onPointerDown }
}

/** Marks something as an event that can be picked up. Events that belong to Google stay put. */
export const carries = (e: { id: string; title: string; start_time: string | null; google_link?: string }, date: string) =>
  e.google_link ? {} : { 'data-ev': e.id, 'data-on': date, 'data-name': e.title, 'data-time': e.start_time ?? undefined }
