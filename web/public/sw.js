// Keeps the app itself openable with no signal, so SOS calls and texts still work.
const CACHE = 'rakshati-v1'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const page = await fetch('/app/', { cache: 'reload' })
    if (!page.ok) throw new Error('App page unavailable')
    const html = await page.clone().text()
    await cache.put('/app/', page)
    const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
    await cache.addAll(files)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin) return

  if (event.request.mode === 'navigate' && url.pathname === '/app/') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try {
        const reply = await fetch(event.request)
        // Stored without its query: a shared link must not stay in the cache.
        if (reply.ok) await cache.put('/app/', reply.clone())
        return reply
      } catch {
        return (await cache.match('/app/')) ?? Response.error()
      }
    })())
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(event.request)
      if (hit) return hit
      const reply = await fetch(event.request)
      if (reply.ok) await cache.put(event.request, reply.clone())
      return reply
    })())
  }
})
