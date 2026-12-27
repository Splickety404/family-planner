// The copy of the world on this device, in IndexedDB. Kept apart for each person who signs in.
import type { Device, Doc, WorldDoc } from './store.ts'

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
let opening: Promise<IDBDatabase> | undefined
const open = () => opening ??= new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('worlds', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('about') }
  r.onsuccess = () => { const db = r.result; db.onclose = () => { opening = undefined }; db.onversionchange = () => { db.close(); opening = undefined }; ok(db) }
  r.onerror = () => { opening = undefined; no(r.error) }
})
const mine = (user: string) => IDBKeyRange.bound(user + '/', user + '/\uffff')
const RESCUE = 'worlds.rescue.'

export const phone: Device = {
  async load(user) {
    const t = (await open()).transaction(['docs', 'about'])
    const [docs, world, since] = await Promise.all([done(t.objectStore('docs').getAll(mine(user))), done(t.objectStore('about').get(user + '/world')), done(t.objectStore('about').get(user + '/since'))])
    return { docs: docs as Doc[], world: world as WorldDoc | undefined, since: since as string | undefined }
  },
  async put(user, { world, since, docs = [], drop = [] }) {
    const t = (await open()).transaction(['docs', 'about'], 'readwrite'), finished = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error) })
    for (const d of docs) t.objectStore('docs').put(d, user + '/' + d.e.id)
    for (const id of drop) t.objectStore('docs').delete(user + '/' + id)
    if (world) t.objectStore('about').put(world, user + '/world')
    if (since !== undefined) t.objectStore('about').put(since, user + '/since')
    await finished
  },
  // Phones can close an app before IndexedDB finishes, so unsent articles are also written the one way that finishes at once.
  rescue(user, docs) { try { if (docs.length) localStorage.setItem(RESCUE + user, JSON.stringify(docs)); else localStorage.removeItem(RESCUE + user) } catch { /* too big: IndexedDB still has all but the last moments */ } },
  rescued(user) { try { return JSON.parse(localStorage.getItem(RESCUE + user) ?? '[]') } catch { return [] } },
  async clear(user) {
    localStorage.removeItem(RESCUE + user)
    const t = (await open()).transaction(['docs', 'about'], 'readwrite')
    t.objectStore('docs').delete(mine(user)); t.objectStore('about').delete(mine(user))
    await new Promise<void>((ok) => { t.oncomplete = t.onabort = () => ok() })
  },
}
