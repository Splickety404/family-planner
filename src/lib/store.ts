// Keeps a copy of the household on this device, shows changes at once, and sends them when it can.
import { apply, inverse } from './changes.ts'
import { TABLES, type Op, type Rows, type TableName } from './types.ts'

export type Result = 'ok' | 'retry' | 'refused'
/** Receipt pictures aren't kept on the device, so they aren't one of its tables. */
export type Batch = TableName | 'receipt_files'
export interface Remote {
  fetch(table: TableName): Promise<Record<string, unknown>[] | null> // null = could not reach it
  send(op: Op): Promise<Result>
  /** Adds many rows at once, leaving any that are already there. False = not all were saved. */
  addMany(table: Batch, rows: object[]): Promise<boolean>
  /** A receipt's picture, kept only until it's sorted. */
  pages?(receipt: string): Promise<string[] | null>
  watch(changed: (table: TableName) => void, connected: () => void): () => void
  /** Asks the server to copy events to Google Calendar. */
  calendar?(now?: boolean): void
  /** Turns Google's events into the planner's own and stops the link. */
  unlinkGoogle?(): Promise<Unlinked>
  /** Copies everything to the Google Sheet now. Resolves with what happened. */
  backup?(): Promise<string>
  /** Connects, checks or disconnects the banks. */
  bank?(action: 'connect' | 'check' | 'disconnect', token?: string): Promise<{ result?: string; error?: string }>
  push?: Push
}
export type Unlinked = { unlinked?: boolean; kept?: number; /** Repeating events that could only be kept for three years. */ ends?: string[]; problem?: string }
export type PushState = 'unsupported' | 'install' | 'denied' | 'off' | 'on'
export interface Push { state(member: string): Promise<PushState>; enable(member: string): Promise<string>; disable(): Promise<void>; test(): Promise<string> }
export interface Box { get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void; keys(): string[] }
export type Snapshot = { rows: Rows; ready: boolean; waiting: number; online: boolean; problem: string; /** When everything was last fetched. */ synced: number }

const CALENDAR = new Set<TableName>(['events', 'event_types', 'members', 'households'])
const CACHE = 'planner.cache', QUEUE = 'planner.op.'
/** A love letter being written on this device. */
export const DRAFT = 'planner.letter'
const empty = () => Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Rows
export const localBox: Box = {
  get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k), keys: () => Object.keys(localStorage),
}
/** Who the copy on this device belongs to, if there is one. */
export const cachedUser = (box: Box = localBox): string | null => { try { return JSON.parse(box.get(CACHE) ?? 'null')?.user ?? null } catch { return null } }
export const waitingCount = (box: Box = localBox) => box.keys().filter((k) => k.startsWith(QUEUE)).length
export const forget = (box: Box = localBox) => box.keys().filter((k) => k === CACHE || k === DRAFT || k.startsWith(QUEUE)).forEach((k) => box.remove(k))

export class Store {
  private base = empty()
  private listeners = new Set<() => void>()
  private sent = 0
  private counter = 0
  private sending: Promise<void> | null = null
  private timers = new Map<TableName, ReturnType<typeof setTimeout>>()
  private retry: ReturnType<typeof setTimeout> | undefined
  private stopWatch = () => {}
  private closed = false
  private loaded = false
  snapshot: Snapshot = { rows: empty(), ready: false, waiting: 0, online: true, problem: '', synced: 0 }
  private remote: Remote
  private user: string
  private box: Box

  constructor(remote: Remote, user: string, box: Box = localBox) {
    this.remote = remote; this.user = user; this.box = box
    const owner = cachedUser(box)
    if (owner && owner !== user) forget(box)
    else if (owner) { this.base = { ...empty(), ...JSON.parse(box.get(CACHE)!).rows }; this.loaded = true }
    this.update({ online: (globalThis.navigator as Navigator | undefined)?.onLine !== false })
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  get = () => this.snapshot

  start() {
    this.closed = false
    this.stopWatch = this.remote.watch((t) => this.soon(t), () => void this.sync())
    void this.sync()
  }
  stop() { this.closed = true; this.stopWatch(); clearTimeout(this.retry); this.timers.forEach(clearTimeout) }

  /** Shows the changes immediately and returns the changes that undo them. */
  change(ops: Op[]): Op[] {
    const back = inverse(this.snapshot.rows, ops)
    for (const op of ops) this.box.set(`${QUEUE}${String(Date.now()).padStart(15, '0')}.${String(this.counter++).padStart(6, '0')}.${Math.random().toString(36).slice(2, 7)}`, JSON.stringify(op))
    this.update()
    void this.flush()
    return back
  }

  /** For imports, which are too big for the waiting list. Needs a connection; safe to repeat if it stops partway. */
  async addMany(batches: [Batch, object[]][]): Promise<boolean> {
    await this.flush()
    if (this.queue().length) return false
    let ok = true
    for (const [table, rows] of batches) if (ok && rows.length) ok = await this.remote.addMany(table, rows)
    this.sent++
    await this.sync()
    return ok
  }

  /** Another tab changed the waiting list. */
  refreshQueue() { this.update() }
  lostConnection() { this.update({ online: false }) }
  clearProblem() { this.update({ problem: '' }) }

  async sync(): Promise<void> {
    await this.flush()
    const before = this.sent
    const all = await this.timed(Promise.all(TABLES.map((t) => this.remote.fetch(t))))
    if (this.closed) return
    if (all.some((r) => r === null)) { this.update({ online: false }); return this.later() }
    if (this.sent !== before) return this.sync() // something was saved meanwhile, so this copy may be old
    TABLES.forEach((t, i) => { (this.base as Record<string, unknown>)[t] = all[i] })
    this.loaded = true
    this.save()
    this.update({ online: true, synced: Date.now() })
  }

  private soon(t: TableName) { clearTimeout(this.timers.get(t)); this.timers.set(t, setTimeout(() => void this.reload(t), 250)) }
  private async reload(t: TableName) {
    const before = this.sent, rows = await this.remote.fetch(t)
    if (!rows || this.closed) return
    if (this.sent !== before) return this.soon(t)
    this.base = { ...this.base, [t]: rows } as Rows
    this.save(); this.update()
  }
  /** Says "offline" when the server takes too long, rather than leaving people guessing. */
  private async timed<T>(work: Promise<T>): Promise<T> {
    const slow = setTimeout(() => { if (!this.closed) this.lostConnection() }, 4000)
    try { return await work } finally { clearTimeout(slow) }
  }
  private later() { clearTimeout(this.retry); if (!this.closed) this.retry = setTimeout(() => void this.sync(), 15000) }

  private queue(): [string, Op][] { return this.box.keys().filter((k) => k.startsWith(QUEUE)).sort().map((k) => [k, JSON.parse(this.box.get(k)!) as Op]) }
  private flush() { return (this.sending ??= this.exclusive(() => this.sendAll()).finally(() => { this.sending = null })) }
  private exclusive(fn: () => Promise<void>) {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks
    return locks ? (locks.request('planner-sync', fn) as Promise<void>) : fn()
  }
  private async sendAll() {
    for (let next = this.queue()[0]; next; next = this.queue()[0]) {
      const [key, op] = next, result = await this.timed(this.remote.send(op))
      if (this.closed) return
      if (result === 'retry') { this.update({ online: false }); return this.later() }
      this.sent++
      if (result === 'ok') { this.base = apply(this.base, [op]); if (CALENDAR.has(op.table)) this.remote.calendar?.() }
      this.box.remove(key)
      this.save()
      this.update(result === 'ok' ? { online: true } : { problem: 'One change couldn’t be saved, so it was undone.' })
      if (result === 'refused') TABLES.forEach((t) => this.soon(t))
    }
  }
  private save() { try { this.box.set(CACHE, JSON.stringify({ user: this.user, rows: this.base })) } catch { /* storage full: still works online */ } }
  private update(more: Partial<Snapshot> = {}) {
    const q = this.queue()
    this.snapshot = { ...this.snapshot, ...more, rows: apply(this.base, q.map(([, op]) => op)), waiting: q.length, ready: this.loaded }
    this.listeners.forEach((fn) => fn())
  }
}
