// Saves World Builder's own files so it opens offline. The writing itself is never handled here.
const CACHE = 'worlds-files-1'
const scope = self.registration.scope

async function saveApp() {
  const page = await fetch(scope, { cache: 'no-cache' })
  if (!page.ok) throw new Error('not ok')
  const html = await page.clone().text(), cache = await caches.open(CACHE)
  const files = [...html.matchAll(/(?:src|href)="(\.{1,2}\/[^"]+)"/g)].map((m) => new URL(m[1], scope).href)
  await Promise.all(files.map(async (f) => { if (!f.includes('/assets/') || !(await cache.match(f))) await cache.add(f) }))
  const keep = new Set([scope, ...files])
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = await (await cache.match(css)).text()
    for (const m of text.matchAll(/url\(([^)]+\.woff2)\)/g)) { const f = new URL(m[1].replace(/["']/g, ''), css).href; keep.add(f); if (/latin-(?!ext)/.test(f) && !(await cache.match(f))) await cache.add(f) }
  }
  await cache.put(scope, page)
  for (const r of await cache.keys()) if (!keep.has(r.url)) await cache.delete(r)
}

self.addEventListener('install', (e) => e.waitUntil(saveApp().then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('worlds-files-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  if (request.mode === 'navigate') {
    if (!request.url.startsWith(scope)) return
    const fresh = fetch(request)
    e.waitUntil(fresh.then((r) => r.ok && saveApp()).catch(() => {}))
    const slow = new Promise((done) => setTimeout(done, 3000)).then(() => caches.match(scope))
    e.respondWith(Promise.race([fresh, slow.then((r) => r || fresh)]).catch(async () => (await caches.match(scope)) || Response.error()))
  } else e.respondWith(caches.match(request).then((hit) => hit || fetch(request)))
})
