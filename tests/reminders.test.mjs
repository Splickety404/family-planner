// Reminders: secure delivery to phones, and sending each one at the right moment.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
const ece = createRequire(import.meta.url)('http_ece')
import { encrypt, fromB64u, makeKeys, toB64u, vapid } from '../supabase/functions/_shared/push.ts'
import { describeRemind, due, news, recipients, remindAt, remindMinutes } from '../supabase/functions/reminders/when.ts'

test('a notification can be read only by the phone it was meant for', async () => {
  const phone = crypto.createECDH('prime256v1'); phone.generateKeys()
  const auth = crypto.randomBytes(16), device = { endpoint: 'https://web.push.apple.com/x', p256dh: toB64u(phone.getPublicKey()), auth: toB64u(auth) }
  const body = await encrypt(JSON.stringify({ title: 'Swim class', body: 'Today at 4 pm' }), device)
  const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: phone, authSecret: auth })
  assert.deepEqual(JSON.parse(plain.toString()), { title: 'Swim class', body: 'Today at 4 pm' })
  const other = crypto.createECDH('prime256v1'); other.generateKeys()
  assert.throws(() => ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: other, authSecret: auth }))
})

test('the sender proof is signed with the app’s key and names Apple’s server', async () => {
  const keys = await makeKeys(), header = await vapid('https://web.push.apple.com/abc/def', keys, 'https://example.test/', 1_800_000_000_000)
  const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)
  assert.equal(k, keys.publicKey); assert.equal(fromB64u(k).length, 65)
  const [h, p, s] = jwt.split('.'), claims = JSON.parse(Buffer.from(fromB64u(p)).toString())
  assert.deepEqual(claims, { aud: 'https://web.push.apple.com', exp: 1_800_000_000 + 43200, sub: 'https://example.test/' })
  const pub = await globalThis.crypto.subtle.importKey('raw', fromB64u(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  assert.ok(await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64u(s), new TextEncoder().encode(h + '.' + p)))
})

const TZ = 'America/Chicago'
const people = [
  { id: 'a', user_id: 'ua', display_name: 'Alex', event_reminders: true, morning_summary: true },
  { id: 'b', user_id: 'ub', display_name: 'Sam', event_reminders: true, morning_summary: false },
  { id: 'k', user_id: null, display_name: 'Kid', event_reminders: true, morning_summary: true },
]
const ev = (x) => ({ id: 'e', title: 'Swim', starts_on: '2026-12-15', ends_on: '2026-12-15', start_time: '16:00', member_ids: ['a'], remind_minutes: 30, location: '', travel_minutes: null, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], ...x })
const at = (s) => new Date(s)
const run = (now, events, todos = [], who = people) => due(at(now), new Date(+at(now) - 5 * 60000), TZ, events, todos, who)

test('an event reminder goes out once, in the right five minutes, to the right people', () => {
  // 4 pm Central is 22:00 UTC, so 30 minutes before is 21:30 UTC.
  assert.deepEqual(run('2026-12-15T21:25:00Z', [ev({})]), [])
  const [m] = run('2026-12-15T21:30:00Z', [ev({})])
  assert.deepEqual(m, { key: 'event:e:2026-12-15:30', to: ['a'], title: 'Swim', body: 'Today at 4 pm', url: './#calendar' })
  assert.deepEqual(run('2026-12-15T21:35:00Z', [ev({})]), [])
  assert.deepEqual(run('2026-12-15T21:30:00Z', [ev({ member_ids: ['k'] })])[0].to, ['a', 'b'])
  assert.deepEqual(run('2026-12-15T21:30:00Z', [ev({ member_ids: ['a'] })], [], people.map((p) => ({ ...p, event_reminders: false }))), [])
})

test('repeating, skipped, all-day and leave-now reminders', () => {
  const weekly = ev({ starts_on: '2026-12-08', repeat_unit: 'week', skipped: ['2026-12-22'] })
  assert.equal(run('2026-12-15T21:30:00Z', [weekly])[0].key, 'event:e:2026-12-15:30')
  assert.deepEqual(run('2026-12-22T21:30:00Z', [weekly]), [])
  const bday = ev({ start_time: null, remind_minutes: 360, starts_on: '2026-12-20', ends_on: '2026-12-20' })
  assert.deepEqual(run('2026-12-20T00:00:00Z', [bday])[0].body, 'Tomorrow, all day') // 6 pm Central the day before
  assert.deepEqual(run('2026-12-20T14:00:00Z', [{ ...bday, remind_minutes: -480 }])[0].body, 'Today, all day') // 8 am Central
  const vet = ev({ start_time: '08:15', travel_minutes: 15, remind_minutes: 15, location: 'Corner Vet' })
  assert.deepEqual(run('2026-12-15T14:00:00Z', [vet])[0].body, 'Time to leave. Starts at 8:15 am, Corner Vet')
  // Summer time: 4 pm Central is 21:00 UTC.
  assert.equal(run('2027-07-01T20:30:00Z', [ev({ starts_on: '2027-07-01', ends_on: '2027-07-01' })]).length, 1)
})

test('the 8 am summary lists each person’s tasks, including a child’s for the parents', () => {
  const t = (x) => ({ id: x.title, due: '2026-12-15', done_at: null, member_ids: ['a'], ...x })
  const todos = [t({ title: 'Trash' }), t({ title: 'Books', due: '2026-12-12' }), t({ title: 'Later', due: '2026-12-16' }), t({ title: 'Feed fish', member_ids: ['k'] }), t({ title: 'Done', done_at: 'x' })]
  assert.deepEqual(run('2026-12-15T13:55:00Z', [], todos), [])
  assert.deepEqual(run('2026-12-15T14:00:00Z', [], todos), [{ key: 'morning:a:2026-12-15', to: ['a'], title: '3 tasks for today', body: 'Due today: Trash, Feed fish. Overdue: Books', url: './#tasks' }])
  assert.deepEqual(recipients(['k'], people, () => true), ['a', 'b'])
})

test('reminder choices read naturally', () => {
  assert.deepEqual([describeRemind(null, false, null), describeRemind(30, false, null), describeRemind(60, false, null), describeRemind(1440, false, null), describeRemind(15, false, 15), describeRemind(-480, true, null)],
    ['No reminder', '30 minutes before', '1 hour before', '1 day before', 'When it’s time to leave (15 minutes before)', 'Morning of, at 8 am'])
})

test('a reminder can be set for any day and time of day', () => {
  for (const start of [null, '09:00', '16:30']) for (const days of [0, 1, 2, 7, 14]) for (const time of ['00:00', '07:15', '18:00', '23:45']) {
    if (!days && start && time > start) continue
    assert.deepEqual(remindAt(remindMinutes(days, time, start), start), { days, time })
  }
  assert.equal(describeRemind(remindMinutes(0, '10:30', null), true, null), 'On the day, at 10:30 am')
  assert.equal(describeRemind(remindMinutes(7, '19:00', null), true, null), 'One week before, at 7 pm')
  assert.equal(describeRemind(remindMinutes(1, '20:00', '16:00'), false, null, '16:00'), 'Day before, at 8 pm')
  // 7 pm Central, a week ahead. The sender used to look only three days ahead.
  const trip = ev({ start_time: null, remind_minutes: remindMinutes(7, '19:00', null), starts_on: '2026-12-22', ends_on: '2026-12-22' })
  assert.equal(run('2026-12-16T01:00:00Z', [trip])[0].body, 'Tuesday, December 22, all day')
  assert.deepEqual(run('2026-12-16T01:05:00Z', [trip]), [])
})

test('the others hear about new and changed events, and the person who did it does not', () => {
  const who = people.map((p) => ({ ...p, event_news: true })), n = (id, event_id, added, x = {}) => ({ id, event_id, by_id: 'a', added, title: 'Event ' + event_id, starts_on: '2026-12-18', start_time: '14:00', ...x })
  const tell = (rows, readers = ['a', 'b', 'k'], w = who) => news(rows, readers, w, '2026-12-15')
  assert.deepEqual(tell([n('1', 'x', true), n('2', 'x', false)]), [{ key: 'news:2:a:x', to: ['b'], title: 'Alex added: Event x', body: 'Fri, Dec 18 at 2 pm', url: './#calendar' }])
  assert.equal(tell([n('1', 'x', false, { start_time: null })])[0].title + tell([n('1', 'x', false, { start_time: null })])[0].body, 'Alex changed: Event xFri, Dec 18, all day')
  const many = tell(['p', 'q', 'r', 's'].map((e, i) => n(String(i), e, true)))
  assert.deepEqual([many.length, many[0].title, many[0].body], [1, 'Alex added 4 events', 'Event p, Event q, Event r and 1 more'])
  assert.deepEqual(tell([n('1', 'x', true)], ['a']), []) // can't see the calendar
  assert.deepEqual(tell([n('1', 'x', true)], ['a', 'b'], who.map((p) => ({ ...p, event_news: false }))), [])
})
