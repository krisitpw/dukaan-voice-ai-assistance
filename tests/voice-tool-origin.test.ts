import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveToolOrigin, verifyPublicToolOrigin } from '../src/lib/voice/tool-origin'

test('production requires a public HTTPS origin and development labels loopback fallback', () => {
  for (const origin of [
    '',
    'http://shop.example',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://10.0.0.1',
    'https://192.168.1.2',
    'https://172.16.0.1',
    'https://169.254.169.254',
    'https://shop.local',
    'https://shop.example/subpath',
    'https://user:pass@shop.example',
    'https://shop.example/?x=1',
  ]) {
    assert.throws(
      () => resolveToolOrigin({ NODE_ENV: 'production', APP_PUBLIC_URL: origin }),
      (e: any) => e.code === 'PUBLIC_CALLBACK_REQUIRED',
    )
  }
  assert.deepEqual(
    resolveToolOrigin({ NODE_ENV: 'production', APP_PUBLIC_URL: 'https://shop.example' }),
    { mode: 'remote', origin: 'https://shop.example' },
  )
  assert.deepEqual(
    resolveToolOrigin({ NODE_ENV: 'development', APP_PUBLIC_URL: 'http://localhost:3000' }),
    { mode: 'local' },
  )
})

test('a login page or generic HTTP 200 cannot masquerade as the public callback health endpoint', async () => {
  const original = globalThis.fetch
  try {
    for (const response of [
      new Response('Sign in'),
      Response.json({ ok: true }),
      Response.json({ service: 'dukaan-voice-tools', ok: false }),
      new Response('', { status: 503 }),
    ]) {
      globalThis.fetch = async () => response
      await assert.rejects(
        verifyPublicToolOrigin('https://shop.example'),
        (e: any) => e.code === 'PUBLIC_CALLBACK_UNREACHABLE',
      )
    }
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), 'https://shop.example/app-api/voice/tools/health')
      assert.equal(init?.redirect, 'error')
      return Response.json({ ok: true, service: 'dukaan-voice-tools' })
    }
    await verifyPublicToolOrigin('https://shop.example')
  } finally {
    globalThis.fetch = original
  }
})
