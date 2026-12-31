// Lets the daily task read app requests and answer them. The key stays in private/sorter.key and is never printed.
//   node tools/requests.mjs list                          open requests, as JSON
//   node tools/requests.mjs reply ID STATUS "What to say"  STATUS is question, ready, live or declined
import { readFile } from 'node:fs/promises'
const at = (p) => new URL('../' + p, import.meta.url), [, , action, request, new_status, new_reply] = process.argv
const stop = (why) => { console.error(why); process.exit(1) }
if (action !== 'list' && !(action === 'reply' && request && new_status && new_reply)) stop('Use: list, or reply ID STATUS "What to say"')
const env = await readFile(at('.env.local'), 'utf8'), setting = (n) => new RegExp(`^${n}=["']?([^"'\\s]+)`, 'm').exec(env)?.[1]
const k = (await readFile(at('private/sorter.key'), 'utf8').catch(() => stop('private/sorter.key is missing.'))).replace(/[^0-9a-f]/gi, '')
const name = action === 'list' ? 'requests_read' : 'requests_reply'
const r = await fetch(`${setting('VITE_SUPABASE_URL')}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: setting('VITE_SUPABASE_PUBLISHABLE_KEY'), 'content-type': 'application/json' }, body: JSON.stringify(action === 'list' ? { k } : { k, request, new_status, new_reply }) })
const out = await r.json().catch(() => null)
if (!r.ok) stop(r.status === 404 ? 'App requests aren’t set up yet (database step 0011).' : out?.message ?? `Problem ${r.status}`)
if (action === 'reply' && !out) stop('That request isn’t here any more.')
console.log(action === 'list' ? JSON.stringify(out, null, 1) : 'Saved.')
