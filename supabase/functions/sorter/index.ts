// The only door the sorter has: read waiting receipts, purchases with no category and where stores were filed before, and save suggestions.
// It can't file, change or delete a purchase, or see plans, balances, bank connections or anything outside the budget.
import postgres from 'npm:postgres@3.4.7'
import { accept, suggestions, type Saved, type Sent } from './check.ts'

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 })
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    const key = req.headers.get('x-sorter-key') ?? ''
    const [k] = key.length === 64 ? await sql`select household_id from private.sorter_key where key = ${key}` : []
    if (!k) return reply({ error: 'Not allowed.' }, 403)
    const h = k.household_id, sent = await req.json() as Sent
    const categories = await sql`select i.id, g.name as "group", i.name from public.budget_items i join public.budget_groups g on g.id = i.group_id where i.household_id = ${h} and not i.hidden and not g.income order by g.position, i.position`
    if (sent.purchases !== undefined) {
      const list = suggestions(sent.purchases, new Set(categories.map((c) => c.id)))
      if (!Array.isArray(list)) return reply(list, 400)
      let saved = 0
      for (const p of list) saved += (await sql`update public.transactions set suggested_id = ${p.category} where id = ${p.id} and household_id = ${h} and item_id is null and not transfer`).count
      return reply({ saved })
    }
    if (!sent.id) {
      const purchases = await sql`select id, to_char(date, 'YYYY-MM-DD') as date, merchant, bank_text, amount from public.transactions where household_id = ${h} and item_id is null and suggested_id is null and not transfer and amount < 0 and source = 'bank' order by date desc limit 100`
      const stores = purchases.length ? await sql`select t.merchant, i.name as category, i.id as category_id, count(*)::int as times from public.transactions t join public.budget_items i on i.id = t.item_id where t.household_id = ${h} and not t.transfer and t.amount < 0 and not i.hidden and t.date > now() - interval '400 days' group by 1, 2, 3 order by times desc limit 600` : []
      const receipts = await sql`select r.id, r.store, to_char(r.bought_on, 'YYYY-MM-DD') as bought_on, r.total, r.lines, r.question, f.pages from public.receipts r left join public.receipt_files f on f.id = r.id where r.household_id = ${h} and r.sorted_at is null order by r.added_at limit 20`
      const learned = await sql`select distinct on (r.store, l->>'name') r.store, l->>'name' as name, l->>'code' as code, i.name as category from public.receipts r cross join lateral jsonb_array_elements(r.lines) l join public.budget_items i on i.id::text = l->>'item_id' where r.household_id = ${h} and r.sorted_at is not null order by r.store, l->>'name', r.sorted_at desc limit 500`
      return reply({ categories, learned, receipts, purchases, stores })
    }
    const [saved] = await sql`select store, total, lines, sorted_at from public.receipts where id = ${String(sent.id)} and household_id = ${h}`
    if (!saved) return reply({ error: 'That receipt isn’t here any more.' }, 404)
    const result = accept(saved as unknown as Saved, sent, new Set(categories.map((c) => c.id)))
    if ('error' in result) return reply(result, 400)
    const { lines, ...rest } = result.row
    try {
      await sql`update public.receipts set ${sql(rest)}, lines = ${sql.json(lines as never)} where id = ${String(sent.id)} and household_id = ${h} and sorted_at is null`
    } catch (e) {
      if ((e as { code?: string }).code !== '23505') throw e
      await sql`update public.receipts set question = 'This receipt was already added. You can remove this copy.' where id = ${String(sent.id)} and household_id = ${h}`
      return reply({ error: 'This receipt was already added.' }, 409)
    }
    return reply({ saved: true, lines })
  } catch (e) { console.error(e); return reply({ error: 'Something went wrong.' }, 500) }
})
