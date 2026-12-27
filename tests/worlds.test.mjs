// World Builder: who can see it, and that writing is never lost between devices.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, HELPER, STRANGER, read, setup } from './helpers.mjs'
import { Store, isDirty } from '../src/worlds/store.ts'
import { planImport, readFile } from '../src/worlds/transfer.ts'

let db, as, me, partner
before(async () => {
  ({ db, as } = await setup())
  await db.exec(await read('../supabase/migrations/0008_worlds.sql'))
  const id = async (u) => (await db.query(`select id from public.members where user_id = '${u}'`)).rows[0].id
  me = await id(A); partner = await id(B)
})

const lit = (v) => v === null ? 'null' : Array.isArray(v) ? `array[${v.map(lit).join(',')}]::` + (v.every((x) => /^[0-9a-f-]{36}$/.test(x)) ? 'uuid[]' : 'text[]') : `'${String(v).replaceAll("'", "''")}'`
const clean = (r) => r && { ...r, updated_at: r.updated_at?.toISOString?.() ?? r.updated_at, deleted_at: r.deleted_at?.toISOString?.() ?? r.deleted_at }
/** The same calls the app makes, against the real tables and rules. */
function remote(net = { up: true }, user = A) {
  const run = async (sql) => (await as(user, sql)).rows.map(clean)
  const insert = async (t, { rev, updated_at, ...row }) => { try { return (await run(`insert into public.${t} (${Object.keys(row)}) values (${Object.values(row).map(lit)}) returning rev, updated_at`))[0] } catch (e) { if (e.code === '23505') return 'conflict'; return { refused: e.message } } }
  const update = async (t, id, rev, row) => { try { return (await run(`update public.${t} set ${Object.entries(row).map(([k, v]) => `${k} = ${lit(v)}`)} where id = '${id}' and rev = ${rev} returning rev, updated_at`))[0] ?? 'conflict' } catch (e) { return { refused: e.message } } }
  const on = (fn, down = undefined) => async (...a) => net.up ? fn(...a) : down
  return {
    member: on(async () => (await run(`select id from public.members where user_id = '${user}'`))[0]?.id ?? null),
    world: on(async (m) => (await run(`select * from public.worlds where member_id = '${m}'`))[0] ?? null),
    addWorld: on((w) => insert('worlds', w), 'retry'), saveWorld: on((id, rev, row) => update('worlds', id, rev, row), 'retry'),
    changed: on((w, since) => run(`select * from public.world_entries where world_id = '${w}' ${since ? `and updated_at >= '${since}'` : ''}`)),
    ids: on(async (w) => (await run(`select id from public.world_entries where world_id = '${w}'`)).map((r) => r.id)),
    entry: on(async (id) => (await run(`select * from public.world_entries where id = '${id}'`))[0] ?? null),
    add: on((e) => insert('world_entries', e), 'retry'),
    save: on(async (...a) => { await net.during?.(); return update('world_entries', ...a) }, 'retry'),
    remove: on(async (id) => { await run(`delete from public.world_entries where id = '${id}'`); return true }, false),
    versions: on((id) => run(`select * from public.world_versions where entry_id = '${id}' order by saved_at desc`)),
    keep: on(async (v) => { await run(`insert into public.world_versions (${Object.keys(v)}) values (${Object.values(v).map(lit)})`); return true }, false),
  }
}
function memory() {
  const docs = new Map(); let world, since, last = []
  return { async load() { return structuredClone({ world, since, docs: [...docs.values()] }) }, async put(_, x) { if (x.world) world = structuredClone(x.world); if (x.since !== undefined) since = x.since; for (const d of x.docs ?? []) docs.set(d.e.id, structuredClone(d)); for (const i of x.drop ?? []) docs.delete(i) },
    rescue(_, d) { last = structuredClone(d) }, rescued: () => last, async clear() { docs.clear(); world = undefined } }
}
const device = async (net, box = memory()) => { const s = new Store(remote(net), box, A); s.said = []; s.say = (m) => s.said.push(m); await s.start(); s.stop(); s.closed = false; return s }
const quiet = (...all) => all.forEach((s) => s.stop())

test('only the writer can see or change their world: not their partner, a helper, a stranger or a visitor', async () => {
  const s = await device(), id = s.create({ name: 'Secret', content: '<p>x</p>' })
  assert.equal(await s.flush(), true)
  s.edit(id, { content: '<p>y</p>' }); await s.flush(); quiet(s)
  for (const t of ['worlds', 'world_entries', 'world_versions']) {
    assert.ok((await as(A, `select * from public.${t}`)).rows.length > 0, t)
    for (const u of [B, HELPER, STRANGER]) assert.equal((await as(u, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/)
  }
  assert.equal((await as(B, `update public.world_entries set name = 'Mine' returning id`)).rows.length, 0)
  assert.equal((await as(B, `delete from public.world_entries returning id`)).rows.length, 0)
  const { world_id } = s.doc(id).e
  await assert.rejects(as(B, `insert into public.world_entries (world_id, member_id, name) values ('${world_id}', '${me}', 'X')`), /row-level security/)
  await assert.rejects(as(B, `insert into public.world_entries (world_id, member_id, name) values ('${world_id}', '${partner}', 'X')`), /foreign key/)
  await assert.rejects(as(B, `insert into public.world_versions (entry_id, member_id, name, content) values ('${id}', '${partner}', 'X', '')`), /foreign key/)
})

test('writing offline is kept through a restart, then saved once', async () => {
  const net = { up: true }, box = memory(), first = await device(net, box)
  net.up = false
  const id = first.create({ name: 'Harbor' })
  first.edit(id, { content: '<p>Salt and rope.</p>' }); await first.flush(); first.leave(); quiet(first)
  const second = await device(net, box)
  assert.equal(second.doc(id).e.content, '<p>Salt and rope.</p>')
  net.up = true
  await second.sync(); await second.sync(); quiet(second)
  assert.equal((await as(A, `select * from public.world_entries where name = 'Harbor'`)).rows.length, 1)
  assert.equal(second.get().waiting, 0)
})

test('typing while a save is sending is never overwritten', async () => {
  const net = { up: true }, s = await device(net), id = s.create({ name: 'Tide', content: 'one' })
  await s.flush()
  net.during = async () => { net.during = undefined; s.edit(id, { content: 'three' }) }
  s.edit(id, { content: 'two' }); await s.flush()
  assert.equal(s.doc(id).e.content, 'three')
  await s.flush(); quiet(s)
  assert.equal((await as(A, `select content from public.world_entries where id = '${id}'`)).rows[0].content, 'three')
})

test('two devices changing the same article keep both versions; different fields simply combine', async () => {
  const phone = await device(), id = phone.create({ name: 'Mara', content: 'start' })
  await phone.flush()
  const laptop = await device()
  laptop.edit(id, { content: 'laptop' }); await laptop.flush()
  phone.edit(id, { content: 'phone' }); await phone.flush()
  assert.equal(phone.doc(id).e.content, 'phone')
  assert.match(phone.said[0], /also changed on another device/)
  assert.ok((await phone.versions(id)).some((v) => v.reason === 'conflict' && v.content === 'laptop'))
  await laptop.sync()
  assert.equal(laptop.doc(id).e.content, 'phone')
  laptop.edit(id, { tags: 'captain' }); await laptop.flush()
  phone.edit(id, { content: 'phone 2' }); await phone.flush(); await laptop.sync(); quiet(phone, laptop)
  for (const s of [phone, laptop]) assert.deepEqual([s.doc(id).e.tags, s.doc(id).e.content], ['captain', 'phone 2'])
})

test('a lost reply doesn’t make a duplicate or a false conflict', async () => {
  const r = remote(), s = new Store({ ...r, add: async (e) => { await r.add(e); return 'retry' } }, memory(), A)
  await s.start()
  const id = s.create({ name: 'Echo', content: 'hi' }); await s.flush()
  s.remote = r; await s.flush(); quiet(s)
  assert.equal((await as(A, `select * from public.world_entries where name = 'Echo'`)).rows.length, 1)
  assert.equal((await s.versions(id)).length, 0)
  assert.equal(isDirty(s.doc(id)), false)
})

test('trash, restore and deleting for good reach other devices', async () => {
  const a = await device(), id = a.create({ name: 'Old mill', content: 'x' }); await a.flush()
  const b = await device()
  a.edit(id, { deleted_at: new Date().toISOString() }); await a.flush(); await b.sync()
  assert.ok(b.doc(id).e.deleted_at)
  assert.equal(await a.removeForever(id), true); await b.sync(); quiet(a, b)
  assert.equal(b.doc(id), undefined)
})

test('an earlier version is kept, but not on every autosave', async () => {
  const s = await device(), id = s.create({ name: 'Draft', content: 'v0' }); await s.flush()
  for (const c of ['v1', 'v2', 'v3']) { s.edit(id, { content: c }); await s.flush() }
  assert.deepEqual((await s.versions(id)).map((v) => v.content), ['v0'])
  await db.exec(`update public.world_versions set saved_at = now() - interval '11 minutes' where entry_id = '${id}'`)
  s.edit(id, { content: 'v4' }); await s.flush(); quiet(s)
  assert.deepEqual((await s.versions(id)).map((v) => v.content), ['v3', 'v0'])
})

test('blank entries are never saved, and clearing a name keeps the last one', async () => {
  const s = await device(), blank = s.create({}), named = s.create({ name: 'Kept' })
  s.edit(named, { name: '' }); await s.flush()
  assert.equal((await as(A, `select * from public.world_entries where id = '${blank}'`)).rows.length, 0)
  assert.equal(s.doc(named).e.name, 'Kept')
  s.tidy(blank); quiet(s); assert.equal(s.doc(blank), undefined)
})

test('imports keep links between entries, and importing twice adds nothing', () => {
  const file = readFile(JSON.stringify({ world: { name: 'W' }, types: 'character, location', entries: [
    { id: 'old1', type: 'character', name: 'Mara', content: '<p><a href="#entry:old2" class="entry-link" data-entry-id="old2">Saltmere</a></p>', imageUrl: 'javascript:x' },
    { id: 'old2', type: 'location', name: 'Saltmere', content: '' }] }))
  let n = 0
  const { add, skipped } = planImport(file, [], () => 'new' + ++n)
  assert.equal(skipped, 0)
  assert.match(add[0].row.content, /href="#entry:new2".*data-entry-id="new2"/)
  assert.equal(add[0].row.image, '')
  const again = planImport(file, add.map((a) => ({ id: a.id, deleted_at: null, ...a.row })))
  assert.deepEqual([again.add.length, again.skipped], [0, 2])
  assert.equal(readFile('nope'), 'That file isn’t valid JSON.')
})
