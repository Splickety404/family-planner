// Beeps, spoken commands, and keeping the screen on during a workout.
import { useEffect } from 'react'

let ctx: AudioContext | undefined
/** iPhones only allow sound that began with a tap, so this runs on every button that starts something. */
export function wake() { try { ctx ??= new AudioContext(); if (ctx.state !== 'running') void ctx.resume() } catch { /* no sound here */ } }
export function beep(high = false) {
  navigator.vibrate?.(high ? 300 : 80)
  if (!ctx || ctx.state !== 'running') return
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime, long = high ? .5 : .13
  o.frequency.value = high ? 1046 : 698; o.connect(g).connect(ctx.destination)
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.35, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + long)
  o.start(t); o.stop(t + long)
}
export function speak(text: string) {
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; speechSynthesis.speak(u) } catch { /* no voice here */ }
}
export const hush = () => { try { speechSynthesis.cancel() } catch { /* no voice here */ } }

/** The screen goes back to sleeping on its own when this leaves. */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined, gone = false
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (gone) void l.release(); else lock = l }, () => {}) }
    ask(); document.addEventListener('visibilitychange', ask)
    return () => { gone = true; document.removeEventListener('visibilitychange', ask); void lock?.release() }
  }, [on])
}
