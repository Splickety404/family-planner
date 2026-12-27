// Keeps the world on this device, saves edits here first, then sends them to the database one at a time.
import { FIELDS, FIRST_TYPES, type Entry, type Fields, type Version, type World } from './types.ts'

/** 'conflict' = someone saved a newer revision, or it's gone. 'retry' = couldn't reach the database. */
export type Saved = { rev: number; updated_at: string } | 'conflict' | 'retry' | { refused: string }
export type WorldFields = Pick<World, 'name' | 'description' | 'types'>
export interface Remote {
  /** Undefined = couldn't reach it. Null = this sign-in isn't in a household. */
  member(): Promise<string | null | undefined>
  world(member: string): Promise<World | null | undefined>
  addWorld(w: World): Promise<Saved>
  saveWorld(id: string, rev: number, row: Partial<WorldFields>): Promise<Saved>
  changed(world: string, since: string): Promise<Entry[] | undefined>
  ids(world: string): Promise<string[] | undefined>
  entry(id: string): Promise<Entry | null | undefined>
  add(e: Entry): Promise<Saved>
  save(id: string, rev: number, row: Partial<Fields>): Promise<Saved>
  remove(id: string): Promise<boolean>
  versions(entry: string): Promise<Version[] | undefined>
  keep(v: Pick<Version, 'entry_id' | 'name' | 'content' | 'reason'> & { member_id: string }): Promise<boolean>
}
/** Storage on this device. `rescue` must finish at once, for when the page is closing. */
export interface Device {
  load(user: string): Promise<{ world?: WorldDoc; since?: string; docs: Doc[] }>
  put(user: string, what: { world?: WorldDoc; since?: string; docs?: Doc[]; drop?: string[] }): Promise<void>
  rescue(user: string, docs: Doc[]): void
  rescued(user: string): Doc[]
  clear(user: string): Promise<void>
}
/** `rev` 0 = the database has never had it. `saved` is what the database has. */
export type Doc = { e: Entry; saved: Fields | null; rev: number; at: number; failed?: string }
export type WorldDoc = { w: World; saved: WorldFields | null }
export type Snapshot = { state: 'opening' | 'ready' | 'unreachable' | 'homeless'; world: World; docs: Doc[]; online: boolean; saving: boolean; waiting: number; failed: number; synced: number; stored: boolean }

const eq = (a: unknown, b: unknown) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]))
export const fieldsOf = (e: Entry): Fields => Object.fromEntries(FIELDS.map((k) => [k, e[k]])) as Fields
export const isBlank = (d: Doc) => !d.rev && !d.e.name && !d.e.tags && !d.e.image && !d.e.content.replace(/<(?!img|hr)[^>]*>|&nbsp;|\s/gi, '')
export const isDirty = (d: Doc) => !isBlank(d) && (!d.saved || FIELDS.some((k) => !eq(d.e[k], d.saved![k])))
const changes = <T extends object>(now: T, was: T | null, keys: readonly (keyof T)[]) => Object.fromEntries(keys.filter((k) => !was || !eq(now[k], was[k])).map((k) => [k, now[k]])) as Partial<T>
const W = ['name', 'description', 'types'] as const
const worldFields = (w: World): WorldFields => ({ name: w.name, description: w.description, types: w.types })
const WAIT = 1500, OVERLAP = 10000

export class Store {
  private docs = new Map<string, Doc>()
  private world: WorldDoc = { w: { id: '', member_id: '', name: '', description: '', types: FIRST_TYPES, rev: 0, updated_at: '' }, saved: null }
  private since = ''
  private queue: Promise<unknown> = Promise.resolve()
  private listeners = new Set<() => void>()
  private push?: ReturnType<typeof setTimeout>
  private write?: ReturnType<typeof setTimeout>
  private again?: ReturnType<typeof setTimeout>
  private unwritten = new Set<string>()
  private closed = false
  private started = false
  private status: Omit<Snapshot, 'world' | 'docs' | 'waiting' | 'failed'> = { state: 'opening', online: true, saving: false, synced: 0, stored: true }
  /** Copies what's on screen into the store. Set by the open editor. */
  capture: () => void = () => {}
  say: (message: string) => void = () => {}
  private remote: Remote
  private device: Device
  private user: string
  private snapshot: Snapshot

  constructor(remote: Remote, device: Device, user: string) { this.remote = remote; this.device = device; this.user = user; this.snapshot = this.make() }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  get = () => this.snapshot
  doc = (id: string) => this.docs.get(id)

  async start() {
    this.closed = false
    if (!this.started) {
      this.started = true
      const had = await this.device.load(this.user).catch(() => { this.status.stored = false; return { docs: [] as Doc[] } as Awaited<ReturnType<Device['load']>> })
      if (had.world) this.world = had.world
      this.since = had.since ?? ''
      for (const d of had.docs) this.docs.set(d.e.id, d)
      for (const d of this.device.rescued(this.user)) if (d.at > (this.docs.get(d.e.id)?.at ?? 0)) this.docs.set(d.e.id, d)
      if (this.world.w.id) this.status.state = 'ready'
      this.tell()
    }
    await this.sync()
  }
  stop() { this.closed = true; for (const t of [this.push, this.again]) clearTimeout(t); void this.toDevice() }

  create(start: Partial<Fields>, id: string = crypto.randomUUID()): string {
    const now = new Date().toISOString(), { w } = this.world
    const e: Entry = { id, world_id: w.id, member_id: w.member_id, type: w.types[0] ?? '', name: '', tags: '', content: '', image: '', skip_links: [], deleted_at: null, rev: 0, created_at: now, updated_at: now, ...start }
    this.docs.set(id, { e, saved: null, rev: 0, at: Date.now() })
    this.touched(id)
    return id
  }

  edit(id: string, row: Partial<Fields>) {
    const d = this.docs.get(id)
    if (!d) return
    const next = { ...row }
    if (next.name !== undefined && !next.name.trim() && d.e.name) delete next.name // a cleared name keeps the last one until a new one is typed
    if (!(Object.keys(next) as (keyof Fields)[]).some((k) => !eq(next[k], d.e[k]))) return
    this.docs.set(id, { ...d, e: { ...d.e, ...next }, at: Date.now(), failed: undefined })
    this.touched(id)
  }

  editWorld(row: Partial<WorldFields>) { this.world = { ...this.world, w: { ...this.world.w, ...row } }; void this.device.put(this.user, { world: this.world }).catch(() => {}); this.later(); this.tell() }

  /** Drops a new entry nothing was written in. */
  tidy(id: string) { const d = this.docs.get(id); if (d && isBlank(d)) { this.docs.delete(id); void this.device.put(this.user, { drop: [id] }).catch(() => {}); this.tell() } }

  async removeForever(id: string): Promise<boolean> {
    return this.inLine(async () => {
      const d = this.docs.get(id)
      if (d?.rev && !(await this.remote.remove(id))) return false
      this.docs.delete(id); await this.device.put(this.user, { drop: [id] }).catch(() => {}); this.tell()
      return true
    })
  }

  versions(id: string) { return this.remote.versions(id) }

  private touched(id: string) {
    this.unwritten.add(id)
    clearTimeout(this.write); this.write = setTimeout(() => void this.toDevice(), 250)
    this.later(); this.tell()
  }
  private later() { clearTimeout(this.push); if (!this.closed) this.push = setTimeout(() => void this.flush(), WAIT) }

  private async toDevice() {
    clearTimeout(this.write)
    const docs = [...this.unwritten].map((id) => this.docs.get(id)).filter((d): d is Doc => !!d && !isBlank(d))
    this.unwritten.clear()
    if (!docs.length) return
    try { await this.device.put(this.user, { docs }); if (!this.status.stored) { this.status.stored = true; this.tell() } }
    catch { docs.forEach((d) => this.unwritten.add(d.e.id)); if (this.status.stored) { this.status.stored = false; this.tell() } }
  }

  /** The app is being hidden or closed: save here at once, then try to send. */
  leave() {
    this.capture()
    this.device.rescue(this.user, [...this.docs.values()].filter(isDirty))
    void this.toDevice(); void this.flush()
  }

  /** Runs jobs one after another, so saves never overlap or arrive out of order. */
  private inLine<T>(job: () => Promise<T>): Promise<T> { const run = this.queue.then(job); this.queue = run.catch(() => {}); return run }

  /** Sends everything waiting. True = nothing is left. */
  flush(retryFailed = false): Promise<boolean> {
    this.capture(); clearTimeout(this.push)
    if (retryFailed) for (const [id, d] of this.docs) if (d.failed) this.docs.set(id, { ...d, failed: undefined })
    return this.inLine(() => this.sendAll())
  }

  private async sendAll(): Promise<boolean> {
    if (!this.world.w.id) return false
    const todo = () => [...this.docs.values()].filter((d) => isDirty(d) && !d.failed)
    if (!todo().length && !this.worldDirty()) return ![...this.docs.values()].some((d) => isDirty(d))
    this.set({ saving: true })
    let ok = await this.sendWorld()
    for (const { e } of ok ? todo() : []) if (!(await this.send(e.id))) { ok = false; break }
    this.set(ok ? { saving: false, online: true, synced: Date.now() } : { saving: false, online: false })
    if (!ok) this.tryAgain()
    return ok && !this.snapshot.waiting
  }

  private worldDirty() { const { w, saved } = this.world; return !!w.id && (!saved || W.some((k) => !eq(w[k], saved[k]))) }
  private async sendWorld(): Promise<boolean> {
    for (let tries = 0; this.worldDirty() && tries < 5; tries++) {
      const { w, saved } = this.world, sent = worldFields(w)
      const r = w.rev ? await this.remote.saveWorld(w.id, w.rev, changes(sent, saved, W)) : await this.remote.addWorld(w)
      if (r === 'retry') return false
      if (r === 'conflict') {
        const theirs = await this.remote.world(w.member_id)
        if (!theirs) return false
        this.takeWorld(theirs)
      } else if ('refused' in r) { this.world = { w: { ...w, ...(saved ?? {}) }, saved: saved ?? sent }; this.say('The world’s details couldn’t be saved, so they were put back.') }
      else this.world = { w: { ...this.world.w, ...r }, saved: sent }
      await this.device.put(this.user, { world: this.world }).catch(() => {})
    }
    return true
  }
  /** Takes the database's copy, keeping anything changed here that hasn't been sent. */
  private takeWorld(theirs: World) {
    const { w, saved } = this.world, mine = saved ? changes(worldFields(w), saved, W) : {}
    if (mine.types) mine.types = [...new Set([...mine.types, ...theirs.types.filter((t) => !saved?.types.includes(t))])]
    this.world = { w: { ...theirs, ...mine }, saved: worldFields(theirs) }
  }

  private async send(id: string): Promise<boolean> {
    for (let tries = 0; tries < 5; tries++) {
      const d = this.docs.get(id)
      if (!d || !isDirty(d) || d.failed) return true
      const name = d.e.name.trim() ? d.e.name : 'Untitled', e = { ...d.e, name, world_id: this.world.w.id, member_id: this.world.w.member_id }, sent = fieldsOf(e)
      const r = d.rev ? await this.remote.save(id, d.rev, changes(sent, d.saved, FIELDS)) : await this.remote.add(e)
      if (r === 'retry') return false
      const now = this.docs.get(id)
      if (!now) return true
      if (r === 'conflict') { if (!(await this.settle(id))) return false; continue }
      if ('refused' in r) { this.docs.set(id, { ...now, failed: r.refused }); this.say(`“${name}” couldn’t be saved to the database. It’s still on this device.`) }
      // Anything typed while that was sending differs from `sent`, so it stays marked as unsaved.
      else this.docs.set(id, { ...now, e: { ...now.e, name: now.e.name.trim() ? now.e.name : name, rev: r.rev, updated_at: r.updated_at }, saved: sent, rev: r.rev })
      this.unwritten.add(id); await this.toDevice(); this.tell()
      if ('refused' in r) return true
    }
    return true
  }

  /** Another device saved first. Their untouched fields come in; if both changed the article, theirs is kept in History. */
  private async settle(id: string): Promise<boolean> {
    const theirs = await this.remote.entry(id)
    if (theirs === undefined) return false
    this.capture()
    const d = this.docs.get(id)
    if (!d) return true
    if (!theirs) { this.docs.set(id, { ...d, rev: 0, saved: null }); return true } // deleted for good elsewhere, but edited here: keep it
    const base = fieldsOf(theirs), mine = d.saved ? changes(fieldsOf(d.e), d.saved, FIELDS) : fieldsOf(d.e)
    if (mine.content !== undefined && theirs.content && theirs.content !== mine.content && theirs.content !== d.saved?.content) {
      if (!(await this.remote.keep({ entry_id: id, member_id: theirs.member_id, name: theirs.name, content: theirs.content, reason: 'conflict' }))) return false
      this.say(`“${theirs.name}” was also changed on another device. That version is in History.`)
    }
    const now = this.docs.get(id)!
    const latest = d.saved ? changes(fieldsOf(now.e), d.saved, FIELDS) : fieldsOf(now.e)
    if (mine.deleted_at === undefined) latest.deleted_at = null // still being written here, so it leaves the trash
    this.docs.set(id, { e: { ...theirs, ...latest }, saved: base, rev: theirs.rev, at: Date.now() })
    this.unwritten.add(id)
    return true
  }

  /** Sends what's waiting, then brings in anything new. */
  sync = (): Promise<void> => {
    this.capture()
    return this.inLine(async () => {
      const off = (state?: Snapshot['state']) => { this.set({ online: false, saving: false, ...(state && this.status.state !== 'ready' ? { state } : {}) }); this.tryAgain() }
      if (!this.world.w.id) {
        const member = await this.remote.member()
        if (member === undefined) return off('unreachable')
        if (member === null) return this.set({ state: 'homeless' })
        let w = await this.remote.world(member)
        if (w === null) {
          const r = await this.remote.addWorld({ id: crypto.randomUUID(), member_id: member, name: '', description: '', types: FIRST_TYPES, rev: 0, updated_at: '' })
          if (typeof r === 'object' && 'refused' in r) return off('unreachable')
          w = r === 'retry' ? undefined : await this.remote.world(member)
        }
        if (!w) return off('unreachable')
        this.world = { w, saved: worldFields(w) }
      }
      await this.sendAll()
      if (this.closed) return
      const w = await this.remote.world(this.world.w.member_id), from = this.since && new Date(Date.parse(this.since) - OVERLAP).toISOString()
      const rows = w && await this.remote.changed(this.world.w.id, from), ids = rows && await this.remote.ids(this.world.w.id)
      if (!w || !rows || !ids) return off()
      this.capture() // typing since this began must win
      this.takeWorld(w)
      const there = new Set(ids), drop: string[] = []
      for (const row of rows) {
        const d = this.docs.get(row.id)
        if (row.updated_at > this.since) this.since = row.updated_at
        if (!d || (!isDirty(d) && row.rev > d.rev)) { this.docs.set(row.id, { e: row, saved: fieldsOf(row), rev: row.rev, at: Date.now() }); this.unwritten.add(row.id) }
      }
      for (const [id, d] of this.docs) if (d.rev && !there.has(id)) {
        if (isDirty(d)) this.docs.set(id, { ...d, rev: 0, saved: null })
        else { this.docs.delete(id); drop.push(id) }
      }
      await this.toDevice()
      await this.device.put(this.user, { world: this.world, since: this.since, drop }).catch(() => {})
      this.set({ state: 'ready', online: true, synced: Date.now() })
    })
  }
  private tryAgain() { clearTimeout(this.again); if (!this.closed) this.again = setTimeout(() => void this.sync(), 15000) }

  forget() { this.closed = true; for (const t of [this.push, this.again, this.write]) clearTimeout(t); return this.device.clear(this.user) }

  private set(s: Partial<Store['status']>) { this.status = { ...this.status, ...s }; this.tell() }
  private make(): Snapshot {
    const docs = [...this.docs.values()], dirty = docs.filter(isDirty)
    return { ...this.status, world: this.world.w, docs, waiting: dirty.length + (this.worldDirty() ? 1 : 0), failed: dirty.filter((d) => d.failed).length }
  }
  private tell() { this.snapshot = this.make(); this.listeners.forEach((fn) => fn()) }
}
