import test from 'node:test'
import assert from 'node:assert/strict'
import { shopAPI } from '../src/components/shop/client'

test('shop API preserves structured errors, status and request options', async (t) => {
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/app-api/example')
    assert.equal(init.method, 'PATCH')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.signal, controller.signal)
    assert.equal(init.body, '{"name":"Rice"}')
    return Response.json(
      {
        error: { message: 'Review the name.', code: 'INVALID_NAME', details: { name: 'required' } },
      },
      { status: 422 },
    )
  })
  await assert.rejects(
    shopAPI('/app-api/example', { name: 'Rice' }, 'PATCH', controller.signal),
    (error: any) =>
      error.message === 'Review the name.' &&
      error.status === 422 &&
      error.code === 'INVALID_NAME' &&
      error.details.name === 'required',
  )
})

test('shop API reports non-JSON gateway errors without exposing their HTML', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('<html>Gateway error</html>', { status: 502 }),
  )
  await assert.rejects(
    shopAPI('/app-api/example'),
    (error: any) => error.status === 502 && error.message === 'Request failed. Please retry.',
  )
})

test('shop API rejects malformed successful responses and retains normal JSON results', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(''))
  await assert.rejects(shopAPI('/app-api/example'), /Invalid server response/)
  fetch.mock.mockImplementation(async () => Response.json({ ok: true, docs: [] }))
  assert.deepEqual(await shopAPI('/app-api/example'), { ok: true, docs: [] })
})
