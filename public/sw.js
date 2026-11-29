const CACHE = 'dukaan-ai-static-v3'
const APP_SHELL = ['/', '/manifest.webmanifest', '/dukaan-icon.svg']
const MAX_STATIC_ENTRIES = 256
async function cacheStatic(request, response) {
  const cache = await caches.open(CACHE)
  await cache.put(request, response)
  const keys = await cache.keys()
  const disposable = keys.filter((key) => !APP_SHELL.includes(new URL(key.url).pathname))
  const excess = keys.length - MAX_STATIC_ENTRIES
  if (excess > 0) await Promise.all(disposable.slice(0, excess).map((key) => cache.delete(key)))
}
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)))
  self.skipWaiting()
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('dukaan-ai-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      ),
  )
  self.clients.claim()
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  // Never retain reset/setup tokens, RSC payloads or variant query URLs as cache keys.
  if (url.search || event.request.headers.get('RSC') === '1') return
  // Authentication, APIs, invoices and administrator pages must never enter a shared cache.
  if (!APP_SHELL.includes(url.pathname) && !url.pathname.startsWith('/_next/static/')) return
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          event.waitUntil(cacheStatic(event.request, copy))
        }
        return response
      })
      .catch(() => caches.match(event.request).then((cached) => cached || Response.error())),
  )
})
