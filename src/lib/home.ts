// What each person's Home shows. Saved as one list per person, so nobody changes anyone else's.
import { addDays, nextLanding } from './dates.ts'
import type { CalEvent, Widget } from './types.ts'

/** `key` is a kind of card, and for some kinds what it's about: "cat:<category id>". */
export type Card = { key: string; size: 1 | 2; color: string | null }
export type Look = {
  /** Days shown under the cards. 0 leaves them out. */
  days: 7 | 3 | 1 | 0
  scene: boolean; strip: boolean; filters: boolean; late: boolean
  /** The days come before the cards. */
  daysFirst: boolean
}
export const LOOK: Look = { days: 7, scene: true, strip: true, filters: true, late: true, daysFirst: false }
export const START: Widget[] = [['next', 1], ['today', 1], ['soon', 2]]

const PAGE = '@page'
export function readHome(saved: Widget[] | undefined): { cards: Card[]; look: Look } {
  const page = saved?.find((w) => w[0] === PAGE)?.[2]
  return {
    cards: (saved ?? []).filter((w) => w[0] !== PAGE).map(([key, size, color]) => ({ key, size: size === 2 ? 2 : 1, color: typeof color === 'string' ? color : null })),
    look: { ...LOOK, ...(page && typeof page === 'object' ? page : {}) },
  }
}
export function writeHome(cards: Card[], look: Look): Widget[] {
  const changed = Object.fromEntries(Object.entries(look).filter(([k, v]) => LOOK[k as keyof Look] !== v)) as Partial<Look>
  return [...cards.map(({ key, size, color }): Widget => color ? [key, size, color] : [key, size]), ...(Object.keys(changed).length ? [[PAGE, 1, changed] as Widget] : [])]
}
export function moveCard(cards: Card[], key: string, by: 1 | -1): Card[] {
  const at = cards.findIndex((c) => c.key === key), to = at + by, list = [...cards]
  if (at < 0 || to < 0 || to >= list.length) return cards
  list.splice(to, 0, list.splice(at, 1)[0])
  return list
}
/** "cat:12" is ["cat", "12"]. */
export const parts = (key: string): [kind: string, id: string] => { const i = key.indexOf(':'); return i < 0 ? [key, ''] : [key.slice(0, i), key.slice(i + 1)] }

/** The first day an event starts, today or later. */
export function nextOn(e: CalEvent, today: string): string | null {
  if (!e.repeat_unit) return e.starts_on >= today ? e.starts_on : null
  for (let after = addDays(today, -1), i = 0; i < 400; i++) {
    const d = nextLanding(e, e.starts_on, after)
    if (!d || !e.skipped.includes(d)) return d
    after = d
  }
  return null
}
