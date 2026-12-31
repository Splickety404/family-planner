import { useEffect, useRef, useState, type PointerEvent as Press } from 'react'

export type Spot = { id: string; group: string; before: string | null }
type Held = { id: string; el: HTMLElement; x: number; y: number; touch: boolean; timer?: ReturnType<typeof setTimeout>; ghost?: HTMLElement; dx: number; dy: number; frame: number; end: () => void }

/**
 * Picking up a category and dropping it somewhere else, as in Trello. A mouse drags straight away; a finger
 * holds first, so scrolling still works. `spot` is where it would land now. Cards carry data-item, groups data-group.
 */
export function useDrag(allowed: (id: string, group: string) => boolean, drop: (s: Spot) => void) {
  const box = useRef<HTMLDivElement>(null), held = useRef<Held | null>(null), at = useRef<Spot | null>(null), [spot, show] = useState<Spot | null>(null)
  const latest = useRef({ allowed, drop })
  latest.current = { allowed, drop }

  const groups = () => [...box.current?.querySelectorAll<HTMLElement>('[data-group]') ?? []]
  function aim(h: Held) {
    // The group under the pointer, or the nearest one above or below it in the same column.
    const column = groups().map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => h.x >= r.left && h.x <= r.right)
    const near = column.sort((a, b) => Math.max(a.r.top - h.y, h.y - a.r.bottom, 0) - Math.max(b.r.top - h.y, h.y - b.r.bottom, 0))[0]
    if (!near || !latest.current.allowed(h.id, near.el.dataset.group!)) return
    const next = [...near.el.querySelectorAll<HTMLElement>('[data-item]')].find((c) => { const r = c.getBoundingClientRect(); return c.dataset.item !== h.id && h.y < r.top + r.height / 2 })
    const to = { id: h.id, group: near.el.dataset.group!, before: next?.dataset.item ?? null }, old = at.current
    if (old?.group !== to.group || old.before !== to.before) show(at.current = to)
  }
  function lift(h: Held) {
    const r = h.el.getBoundingClientRect(), ghost = h.el.cloneNode(true) as HTMLElement
    h.dx = h.x - r.left; h.dy = h.y - r.top
    ghost.className = 'cat ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.style.width = r.width + 24 + 'px'
    document.body.append(h.ghost = ghost)
    // Groups keep their columns while something is moving, so nothing jumps away from the pointer.
    const lefts = [...new Set(groups().map((g) => Math.round(g.getBoundingClientRect().left)))].sort((a, b) => a - b)
    for (const [g, n] of groups().map((g) => [g, lefts.indexOf(Math.round(g.getBoundingClientRect().left)) + 1] as const)) g.style.gridColumnStart = String(n)
    box.current?.style.setProperty('--gap', r.height + 'px')
    document.documentElement.classList.add('dragging')
    if (h.touch) navigator.vibrate?.(10)
    const move = () => {
      ghost.style.transform = `translate(${h.x - h.dx - 12}px,${h.y - h.dy}px) rotate(2deg)`
      const edge = 90, by = h.y < edge ? h.y - edge : h.y > innerHeight - edge ? h.y - innerHeight + edge : 0
      if (by) scrollBy(0, by / 6)
      aim(h); h.frame = requestAnimationFrame(move)
    }
    move()
  }
  function finish(keep: boolean) {
    const h = held.current
    if (!h) return
    if (keep && h.ghost) aim(h) // a quick drop can come before the next frame
    const to = at.current
    held.current = at.current = null
    clearTimeout(h.timer); cancelAnimationFrame(h.frame); h.end()
    if (!h.ghost) return
    h.ghost.remove(); document.documentElement.classList.remove('dragging')
    for (const g of groups()) g.style.gridColumnStart = ''
    show(null)
    // Letting go also counts as a click, which would open the category.
    const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault() }
    addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true), 300)
    if (keep && to) latest.current.drop(to)
  }

  const pick = (id: string) => (e: Press<HTMLElement>) => {
    if (e.button || !e.isPrimary || held.current) return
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
    const h: Held = held.current = { id, el: e.currentTarget, x: e.clientX, y: e.clientY, touch, dx: 0, dy: 0, frame: 0, end: () => { removeEventListener('pointermove', moved); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', key); removeEventListener('blur', away) } }
    if (touch) h.timer = setTimeout(() => { if (held.current === h) lift(h) }, 350)
  }

  useEffect(() => {
    const el = box.current
    if (!el) return
    // Once a category is lifted, the finger moves it instead of the page. Holding shouldn't open a menu either.
    const still = (e: Event) => { if (held.current?.ghost && e.cancelable) e.preventDefault() }, menu = (e: Event) => { if (held.current?.touch) e.preventDefault() }
    el.addEventListener('touchmove', still, { passive: false }); el.addEventListener('contextmenu', menu)
    return () => { el.removeEventListener('touchmove', still); el.removeEventListener('contextmenu', menu); finish(false) }
  }, [])
  return { box, spot, pick }
}
