// Used by the scheduled Claude task to sort receipts. The key stays in private/sorter.key and is never printed.
//   node tools/sort.mjs list FOLDER     saves waiting receipts and their pictures in FOLDER
//   node tools/sort.mjs save FILE.json  sends one suggestion: { id, receipt?, categories?, question? } or { purchases: [{ id, category }] }
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const at = (p) => new URL('../' + p, import.meta.url), [, , action, path] = process.argv
if (!['list', 'save'].includes(action) || !path) { console.error('Use: list FOLDER, or save FILE.json'); process.exit(1) }
const url = /^VITE_SUPABASE_URL=["']?([^"'\s]+)/m.exec(await readFile(at('.env.local'), 'utf8'))?.[1], key = (await readFile(at('private/sorter.key'), 'utf8')).replace(/[^0-9a-f]/gi, '')
const call = async (body) => { const r = await fetch(url + '/functions/v1/sorter', { method: 'POST', headers: { 'x-sorter-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) }), out = await r.json(); if (!r.ok) { console.error(out.error ?? r.status); process.exit(1) } return out }
if (action === 'save') console.log(JSON.stringify(await call(JSON.parse(await readFile(path, 'utf8')))))
else {
  const { categories, learned, receipts, purchases = [], stores = [] } = await call({})
  await mkdir(path, { recursive: true })
  for (const r of receipts) {
    r.pictures = []
    for (const [i, page] of (r.pages ?? []).entries()) { const file = join(path, `${r.id}-${i + 1}.jpg`); await writeFile(file, Buffer.from(page.split(',')[1], 'base64')); r.pictures.push(file) }
    delete r.pages
  }
  await writeFile(join(path, 'waiting.json'), JSON.stringify({ categories, learned, receipts, stores, purchases }, null, 1))
  console.log(`${receipts.length || purchases.length ? `${receipts.length} receipts and ${purchases.length} purchases` : 0} waiting. Details are in ${join(path, 'waiting.json')}`)
}
