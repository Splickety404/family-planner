// Draws an exercise as a small figure moving between two poses.
import { useMemo } from 'react'
import type { Exercise, Pose } from '../lib/exercises.ts'

type P = [number, number]
const BACK = 38, NECK = 15, ARM: P = [19, 18], LEG: P = [25, 25], STEPS = 8
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
/** Shoulder to hand, or hip to foot, with the joint between at the right distance from both. */
function limb(from: P, to: P, [l1, l2]: P, way: number): [P, P, P] {
  const dx = to[0] - from[0], dy = to[1] - from[1], real = Math.hypot(dx, dy) || 1, d = Math.min(real, l1 + l2 - .2), u: P = [dx / real, dy / real]
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * way
  return [from, [from[0] + u[0] * along - u[1] * out, from[1] + u[1] * along + u[0] * out], [from[0] + u[0] * d, from[1] + u[1] * d]]
}
function frame(e: Exercise, t: number) {
  const { a, b } = e, hip = mix(a.hip, b.hip, t), lean = ((a.lean ?? 0) + ((b.lean ?? 0) - (a.lean ?? 0)) * t) * Math.PI / 180, up: P = [Math.sin(lean), -Math.cos(lean)]
  const shoulder: P = [hip[0] + up[0] * BACK, hip[1] + up[1] * BACK], head: P = [shoulder[0] + up[0] * NECK, shoulder[1] + up[1] * NECK]
  const side = (i: number, w: number) => e.front ? (i ? w : -w) : 0, both = (k: 'hands' | 'feet') => a[k].map((p, i) => mix(p, (b as Pose)[k][i], t))
  return {
    hip, shoulder, head,
    arms: both('hands').map((h, i) => limb([shoulder[0] + side(i, 10), shoulder[1] + (e.front ? 2 : 0)], h, ARM, e.elbow?.[i] ?? 1)),
    legs: both('feet').map((f, i) => limb([hip[0] + side(i, 5), hip[1]], f, LEG, e.knee?.[i] ?? (e.front ? (i ? -1 : 1) : -1))),
  }
}
const n = (x: number) => x.toFixed(1), path = (ps: P[]) => 'M' + ps.map((p) => p.map(n).join(' ')).join('L')

export function Figure({ of: e, still, label }: { of: Exercise; /** Shows the end pose only. */ still?: boolean; label?: boolean }) {
  const frames = useMemo(() => { const go = Array.from({ length: STEPS + 1 }, (_, i) => frame(e, (1 - Math.cos(Math.PI * i / STEPS)) / 2)); return go }, [e])
  const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  // With motion turned down, the start is shown faintly behind the end.
  if (still || calm) return <svg className="fig" viewBox="14 -12 172 148" role={label ? 'img' : undefined} aria-label={label ? e.name : undefined} aria-hidden={!label || undefined}><Scene e={e} />{!still && !e.hold && <g opacity=".28"><Body e={e} frames={[frames[0]]} /></g>}<Body e={e} frames={[frames[e.a.feet.length > 1 && !e.load ? 0 : STEPS]]} /></svg>
  return <svg className="fig" viewBox="14 -12 172 148" role={label ? 'img' : undefined} aria-label={label ? e.name : undefined} aria-hidden={!label || undefined}><Scene e={e} /><Body e={e} frames={[...frames, ...frames.slice(0, -1).reverse()]} /></svg>
}
const Scene = ({ e }: { e: Exercise }) => <><path d="M18 134.500H182" className="fl" />{e.rack && <path className="bl" d={`M${e.rack[0]} 133V${e.rack[1] - 22}M${e.rack[0]} ${e.rack[1] + 7}H${e.rack[0] + (e.rack[0] > 100 ? -11 : 11)}v-5`} />}{e.mill !== undefined && <><path className="ml" d={`M44 ${134 + e.mill / 7}L150 ${134 - e.mill * .55}`} /><path className="bl" d={`M150 ${134 - e.mill * .55}L160 62M160 62H146`} /></>}{e.bench && <><rect className="bn" x={e.bench[0]} y={e.bench[2]} width={e.bench[1]} height="7" rx="3" /><path className="bl" d={`M${e.bench[0] + 9} ${e.bench[2] + 7}V133M${e.bench[0] + e.bench[1] - 9} ${e.bench[2] + 7}V133`} /></>}</>

const QUICK = ['Run', 'High knees', 'Jumping jacks', 'Mountain climbers', 'March in place', 'Walk', 'Incline walk']
function Body({ e, frames }: { e: Exercise; frames: ReturnType<typeof frame>[] }) {
  const dur = e.hold ? '4s' : QUICK.includes(e.name) ? '1.1s' : '3.2s', moving = frames.length > 1
  const line = (cls: string, of: (f: ReturnType<typeof frame>) => P[]) => <path className={cls} d={path(of(frames[0]))}>{moving && <animate attributeName="d" dur={dur} repeatCount="indefinite" values={frames.map((f) => path(of(f))).join(';')} />}</path>
  const at = (of: (f: ReturnType<typeof frame>) => P, what: React.ReactNode) => <g transform={`translate(${of(frames[0]).map(n).join(' ')})`}>{moving && <animateTransform attributeName="transform" type="translate" dur={dur} repeatCount="indefinite" values={frames.map((f) => of(f).map(n).join(' ')).join(';')} />}{what}</g>
  const far = e.front ? '' : ' far', held = (i: number) => at((f) => f.arms[i][2], e.holds === 'bar' ? <><circle r="13" className="wt" /><circle r="3" className="hub" /></> : <path className="db" d="M-7 0H7M-7-4V4M7-4V4" />)
  return <>
    {frames[0].legs[1] && line('lg' + 'l' + far, (f) => f.legs[1])}{frames[0].arms[1] && line('am' + far, (f) => f.arms[1])}
    {line('lgl', (f) => f.legs[0])}{line('bk', (f) => [f.hip, f.shoulder])}{at((f) => f.head, <circle r="8.500" className="hd" />)}
    {e.holds === 'bar' && held(0)}{line('am', (f) => f.arms[0])}{e.holds && e.holds !== 'bar' && held(0)}{e.front && e.holds && held(1)}
  </>
}
