import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createContext, runInContext } from 'node:vm'
async function worker() {
  const handlers: Record<string, (event: any) => void> = {},
    entries = new Map<string, unknown>()
  const cache = {
    put: async (request: Request, value: unknown) => {
      entries.set(request.url, value)
    },
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (request: Request) => entries.delete(request.url),
  }
  const context = createContext({
    URL,
    Promise,
    caches: { open: async () => cache },
    self: {
      location: { origin: 'https://app.example' },
      addEventListener: (name: string, fn: (e: any) => void) => {
        handlers[name] = fn
      },
    },
  })
  runInContext(await readFile('public/sw.js', 'utf8'), context)
  return {
    handlers,
    entries,
    cacheStatic: runInContext('cacheStatic', context) as (r: Request, v: unknown) => Promise<void>,
  }
}
test('service worker never caches private APIs, admin, reset tokens, RSC or cross-origin requests', async () => {
  const { handlers } = await worker()
  for (const [url, headers] of [
    ['https://app.example/app-api/data/bills', {}],
    ['https://app.example/superadmin', {}],
    ['https://app.example/?resetToken=synthetic', {}],
    ['https://app.example/', { RSC: '1' }],
    ['https://other.example/', {}],
  ] as const) {
    let intercepted = false
    handlers.fetch({
      request: new Request(url, { headers }),
      respondWith: () => {
        intercepted = true
      },
    })
    assert.equal(intercepted, false, url)
  }
})
test('static cache stays bounded while preserving the complete offline shell', async () => {
  const { entries, cacheStatic } = await worker()
  for (const path of ['/', '/manifest.webmanifest', '/dukaan-icon.svg'])
    entries.set('https://app.example' + path, {})
  for (let i = 0; i < 260; i++) entries.set(`https://app.example/_next/static/chunk-${i}.js`, {})
  await cacheStatic(new Request('https://app.example/_next/static/new.js'), {})
  assert.equal(entries.size, 256)
  for (const path of ['/', '/manifest.webmanifest', '/dukaan-icon.svg'])
    assert(entries.has('https://app.example' + path))
})
