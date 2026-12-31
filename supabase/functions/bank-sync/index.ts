// Brings in bank transactions from SimpleFIN, read-only. Runs a few times a day, and when an owner taps Check now.
// The connection's address stays in the database's private area; the app never receives it.
import postgres from 'npm:postgres@3.4.7'
import { cors, reply, signedIn } from '../_shared/google.ts'
import { cents, explain, fromToken, plan, problems, read, SLOW, trusted, type Incoming, type Seen, type Tx } from './plan.ts'

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 })
const RECENT = 'Checked within the last hour. Banks update about once a day.'

type Account = { id?: unknown; name?: unknown; conn_id?: unknown; currency?: unknown; balance?: unknown; 'balance-date'?: unknown; transactions?: unknown }
type Answer = { errlist?: unknown; connections?: { conn_id?: unknown; name?: unknown; org_name?: unknown }[]; accounts?: Account[] }

async function ask(address: string, query: Record<string, string>): Promise<Answer | { status: number; body?: unknown }> {
  const u = trusted(address)
  if (!u) return { status: 403 }
  const auth = btoa(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password))
  u.username = u.password = ''
  // SimpleFIN can be slow while it asks the banks. Supabase stops waiting at 150 seconds, so this gives up before that.
  const stop = AbortSignal.timeout(110000), where = `${u.href.replace(/\/$/, '')}/accounts?${new URLSearchParams({ version: '2', ...query })}`
  for (let again = false; ; again = true) {
    try {
      const r = await fetch(where, { headers: { authorization: 'Basic ' + auth }, signal: stop }), text = await r.text()
      let body = null
      try { body = JSON.parse(text) } catch { /* not every refusal comes with details */ }
      return !r.ok ? { status: r.status, body } : body ?? { status: 502 }
    } catch (e) {
      if (stop.aborted) return { status: SLOW }
      // Only the kind of error is logged, because its text can hold the private address.
      console.error('SimpleFIN could not be reached:', e instanceof Error ? e.name : 'unknown')
      if (again) return { status: 0 }
      await new Promise((ok) => setTimeout(ok, 3000))
    }
  }
}

async function check(household: string, scheduled: boolean): Promise<string> {
  const day = (k: string) => sql`to_char(${sql(k)}, 'YYYY-MM-DD')`
  const [a] = await sql`select b.url, b.asked_at > now() - case when l.problem is null then interval '55 minutes' else interval '10 minutes' end as recent, l.problem, l.synced_at, to_char(l.starts_on, 'YYYY-MM-DD') as starts, coalesce(h.time_zone, 'America/Chicago') as zone
    from private.bank_access b join public.bank_links l on l.id = b.household_id join public.households h on h.id = b.household_id where b.household_id = ${household}`
  if (!a) return 'No bank is connected.'
  if (a.recent && a.synced_at && !scheduled) return a.problem ? 'Checked in the last ten minutes. Try again shortly.' : RECENT
  const zone = a.zone as string, today = new Date().toLocaleDateString('en-CA', { timeZone: zone }), back = (n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10)
  const active = (await sql`select id from public.bank_accounts where household_id = ${household} and active`).length > 0
  // SimpleFIN gives at most 90 days at a time. Looking well back catches anything a bank reports late.
  const from = [[a.starts as string, back(85)].sort()[1], back(7)].sort()[0]
  await sql`update private.bank_access set asked_at = now() where household_id = ${household}`
  const got = await ask(a.url, active ? { pending: '1', 'start-date': String(Date.parse(from) / 1000 - 86400) } : { 'balances-only': '1' })
  const fail = async (problem: string) => { await sql`update public.bank_links set problem = ${problem} where id = ${household}`; return problem }
  if ('status' in got) { console.error('SimpleFIN answered', got.status); return fail(explain(got.status, new Date().toLocaleString('en-US', { timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), got.body)) }

  const conn = new Map((got.connections ?? []).map((c) => [String(c.conn_id), String(c.org_name || c.name || '').slice(0, 80)]))
  const list = (got.accounts ?? []).filter((x) => x.id && (x.currency ?? 'USD') === 'USD').map((x) => ({ raw: x, remote_key: `${x.conn_id ?? ''}|${x.id}`, bank: conn.get(String(x.conn_id)) ?? '', name: String(x.name ?? 'Account').replace(/\s+/g, ' ').trim().slice(0, 100), balance: cents(x.balance), at: Number(x['balance-date']) || null }))
  const errors = (Array.isArray(got.errlist) ? got.errlist : []) as { code?: unknown; conn_id?: unknown; account_id?: unknown }[]
  const broken = (x: Account) => errors.some((e) => String(e.account_id ?? '') === String(x.id) || (!!e.conn_id && String(e.conn_id) === String(x.conn_id)))

  return await sql.begin(async (tx) => {
    // One check at a time per household, so two phones can't both add the same purchase.
    await tx`select pg_advisory_xact_lock(hashtext(${'bank-sync:' + household}))`
    const have = await tx`select id, remote_key, bank, name, active from public.bank_accounts where household_id = ${household}`
    const ids = new Map<string, string>()
    for (const x of list) {
      let old = have.find((h) => h.remote_key === x.remote_key)
      if (!old) {
        // Signing in to a bank again can give the same account a new number.
        const lost = have.filter((h) => h.bank === x.bank && h.name === x.name && !list.some((l) => l.remote_key === h.remote_key))
        if (lost.length === 1 && list.filter((l) => l.bank === x.bank && l.name === x.name).length === 1) { old = lost[0]; old.remote_key = x.remote_key }
      }
      const at = x.at ? new Date(x.at * 1000) : null
      const [row] = old ? await tx`update public.bank_accounts set remote_key = ${x.remote_key}, bank = ${x.bank}, name = ${x.name}, balance = ${x.balance}, balance_at = ${at} where id = ${old.id} returning id, active`
        : await tx`insert into public.bank_accounts (household_id, remote_key, bank, name, balance, balance_at) values (${household}, ${x.remote_key}, ${x.bank}, ${x.name}, ${x.balance}, ${at}) returning id, active`
      if (row.active) ids.set(x.remote_key, row.id)
    }
    const names = new Map(list.flatMap((x) => [[String(x.raw.id), `${x.bank} ${x.name}`.trim()] as const])), said = problems(errors, new Map([...names, ...conn]))
    if (!active) { await tx`update public.bank_links set problem = ${said} where id = ${household}`; return list.length ? 'Choose which accounts to bring in.' : 'SimpleFIN didn’t list any accounts.' }

    const using = list.filter((x) => ids.has(x.remote_key))
    const incoming = using.flatMap((x) => (Array.isArray(x.raw.transactions) ? x.raw.transactions : []).map((t) => read(t, ids.get(x.remote_key)!, zone, today)).filter((t): t is Incoming => !!t))
    const seen = await tx`select account_id, remote_id, tx_id, pending, amount, ${day('day')} as day, merchant, bank_text, to_char(missing_since, 'YYYY-MM-DD') as missing_since
      from private.bank_seen where account_id = any(${[...ids.values()]}::uuid[]) and (pending or day >= ${back(100)}::date)` as unknown as Seen[]
    const rows = await tx`select id, item_id, ${day('date')} as date, merchant, amount, account, transfer, split_id, source, pending from public.transactions
      where household_id = ${household} and (date >= ${back(100)}::date or pending)` as unknown as Tx[]
    const steps = plan(incoming, seen, rows, {
      complete: new Set(using.filter((x) => !broken(x.raw)).map((x) => ids.get(x.remote_key)!)),
      cards: new Set(using.filter((x) => (x.balance ?? 0) < 0 || /card|visa|mastercard|amex/i.test(x.name)).map((x) => ids.get(x.remote_key)!)),
      names: new Map(using.map((x) => [ids.get(x.remote_key)!, x.name])), starts: a.starts as string, today, newId: () => crypto.randomUUID(),
    })
    for (let i = 0; i < steps.add.length; i += 200) await tx`insert into public.transactions ${tx(steps.add.slice(i, i + 200).map((t) => ({ ...t, household_id: household })))}`
    for (const c of steps.change) await tx`update public.transactions set ${tx(c.set)} where id = ${c.id} and household_id = ${household}`
    if (steps.remove.length) await tx`delete from public.transactions where household_id = ${household} and id = any(${steps.remove}::uuid[])`
    for (const f of steps.forget) await tx`delete from private.bank_seen where account_id = ${f.account_id} and remote_id = ${f.remote_id}`
    for (let i = 0; i < steps.seen.length; i += 200) await tx`insert into private.bank_seen ${tx(steps.seen.slice(i, i + 200), 'account_id', 'remote_id', 'tx_id', 'pending', 'amount', 'day', 'merchant', 'bank_text', 'missing_since')}
      on conflict (account_id, remote_id) do update set tx_id = excluded.tx_id, pending = excluded.pending, amount = excluded.amount, merchant = excluded.merchant, bank_text = excluded.bank_text, missing_since = excluded.missing_since`
    await tx`update public.bank_links set synced_at = now(), problem = ${said} where id = ${household}`
    const n = steps.add.filter((t) => !t.transfer).length
    return said ?? (n ? `${n} new ${n === 1 ? 'transaction' : 'transactions'}` : 'Nothing new from the bank')
  }) as string
}

async function connect(household: string, token: string): Promise<{ error?: string; result?: string }> {
  const claim = fromToken(token)
  if (!claim) return { error: 'That isn’t a SimpleFIN setup token. Copy the whole token and try again.' }
  const r = await fetch(claim, { method: 'POST', headers: { 'content-length': '0' }, signal: AbortSignal.timeout(30000) }).catch(() => null)
  if (!r) return { error: 'SimpleFIN couldn’t be reached. Try again in a minute.' }
  if (r.status === 403) return { error: 'This setup token was already used or has expired. If you didn’t use it, remove it at SimpleFIN, because someone else may have. Then make a new one.' }
  const url = r.ok ? trusted(await r.text()) : null
  if (!url) return { error: `SimpleFIN didn’t accept the token (${r.status}). Make a new one and try again.` }
  await sql.begin(async (tx) => {
    await tx`insert into private.bank_access (household_id, url) values (${household}, ${url.href}) on conflict (household_id) do update set url = excluded.url, asked_at = null`
    // Starts with the budget, so months kept as history aren't counted twice.
    await tx`insert into public.bank_links (id, household_id, starts_on) select id, id, coalesce(budget_start, date_trunc('month', now())::date) from public.households where id = ${household}
      on conflict (id) do update set problem = null, synced_at = null`
  })
  return { result: await check(household, false) }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    // The schedule proves itself with the key only the database knows.
    const key = req.headers.get('x-backup-key')
    if (key) {
      const [k] = await sql`select key from private.backup_key`
      if (!k || k.key !== key) return reply({ error: 'Not allowed.' }, 403)
      const results = []
      for (const h of await sql`select b.household_id as id from private.bank_access b where exists (select 1 from public.bank_accounts c where c.household_id = b.household_id and c.active)`) results.push(await check(h.id, true).catch((e) => { console.error(e); return 'failed' }))
      return reply({ checked: results.length })
    }
    const user = await signedIn(req)
    if (!user) return reply({ error: 'Sign in first.' }, 401)
    const [m] = await sql`select household_id from public.members where user_id = ${user} and role = 'owner' limit 1`
    if (!m) return reply({ error: 'Only owners can connect banks.' }, 403)
    const body = await req.json().catch(() => ({})) as { action?: string; token?: string }
    if (body.action === 'connect') return reply(await connect(m.household_id, String(body.token ?? '')))
    if (body.action === 'disconnect') {
      await sql`delete from private.bank_access where household_id = ${m.household_id}`
      await sql`delete from public.bank_links where id = ${m.household_id}`
      return reply({ result: 'Banks disconnected' })
    }
    return reply({ result: await check(m.household_id, false) })
  } catch (e) { console.error(e instanceof Error ? e.message : 'failed'); return reply({ error: 'The bank check failed. It will try again later.' }, 500) }
})
