const CACHE = 'dukaan-ai-static-v2'
const APP_SHELL = ['/', '/manifest.webmanifest', '/dukaan-icon.svg']
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)))
  self.skipWaiting()
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('dukaan-ai-') && key !== CACHE).map((key) => caches.delete(key)),
  )))
  self.clients.claim()
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  // Authentication, APIs, invoices and administrator pages must never enter a shared cache.
  if (!APP_SHELL.includes(url.pathname) && !url.pathname.startsWith('/_next/static/')) return
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok && response.type === 'basic') {
      const copy = response.clone()
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)))
    }
    return response
  }).catch(() => caches.match(event.request).then((cached) => cached || Response.error())))
})
