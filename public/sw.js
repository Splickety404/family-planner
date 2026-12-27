// Saves the app's own files so it opens offline. Family data is never handled here.
const CACHE = 'planner-files-2'
const scope = self.registration.scope

async function saveApp() {
  const page = await fetch(scope, { cache: 'no-cache' })
  if (!page.ok) throw new Error('not ok')
  const html = await page.clone().text(), cache = await caches.open(CACHE)
  const files = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => new URL(m[1], scope).href)
  await Promise.all(files.map(async (f) => { if (!f.includes('/assets/') || !(await cache.match(f))) await cache.add(f) }))
  // Fonts are named inside the stylesheet.
  const keep = new Set([scope, ...files])
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = await (await cache.match(css)).text()
    for (const m of text.matchAll(/url\(([^)]+\.woff2)\)/g)) { const f = new URL(m[1].replace(/["']/g, ''), css).href; keep.add(f); if (/latin-(?!ext)/.test(f) && !(await cache.match(f))) await cache.add(f) }
  }
  await cache.put(scope, page)
  for (const r of await cache.keys()) if (!keep.has(r.url)) await cache.delete(r)
}

self.addEventListener('install', (e) => e.waitUntil(saveApp().then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('planner-files-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  if (request.url.startsWith(scope + 'worlds/')) return // World Builder looks after itself
  if (request.mode === 'navigate') {
    const fresh = fetch(request)
    e.waitUntil(fresh.then((r) => r.ok && saveApp()).catch(() => {}))
    const slow = new Promise((done) => setTimeout(done, 3000)).then(() => caches.match(scope))
    e.respondWith(Promise.race([fresh, slow.then((r) => r || fresh)]).catch(async () => (await caches.match(scope)) || Response.error()))
  } else e.respondWith(caches.match(request).then((hit) => hit || fetch(request)))
})

// Reminders. Every message is shown, as iPhones require.
self.addEventListener('push', (e) => {
  let m = { title: 'Family planner', body: '', url: './' }
  try { m = { ...m, ...e.data.json() } } catch {}
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, tag: m.tag, icon: './icon-192.png', data: { url: m.url } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || './', scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
    const tab = open.find((c) => c.url.startsWith(scope))
    return tab ? tab.focus().then((c) => c.navigate(url)).catch(() => {}) : self.clients.openWindow(url)
  }))
})
