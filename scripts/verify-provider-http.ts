import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { getAuth } = await import('../src/lib/mysql/auth')
const { getPool } = await import('../src/lib/mysql/database')
const input = JSON.parse(readFileSync(0, 'utf8')) as { email: string; password: string }
const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
let cookie = '',
  checks = 0
async function call(path: string, body?: unknown, session = cookie) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: base,
      ...(session ? { Cookie: session } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { response, data: await response.json().catch(() => null) }
}
function checked(message: string) {
  checks++
  console.log(`PASS ${message}`)
}
try {
  for (const path of ['/', '/superadmin']) {
    assert.equal((await fetch(base + path)).status, 200)
    checked(`production page ${path}`)
  }
  let result = await call('/app-api/platform/provider-credentials?provider=deepgram', undefined, '')
  assert.equal(result.response.status, 401)
  checked('credential status requires superadmin')
  result = await call('/app-api/platform/auth', input, '')
  assert.equal(result.response.status, 200)
  cookie = result.response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  result = await call('/app-api/platform/provider-credentials?provider=deepgram')
  assert.equal(result.response.status, 200)
  assert(Array.isArray(result.data.fields))
  assert.equal(result.response.headers.get('cache-control'), 'private, no-store')
  assert(!JSON.stringify(result.data).includes('ciphertext'))
  assert(!JSON.stringify(result.data).includes('authTag'))
  assert(result.data.fields.every((field: Record<string, unknown>) => !('value' in field)))
  checked('authenticated credential status is write-only and uncached')
  result = await call('/app-api/platform/integrations')
  assert.equal(result.response.status, 200)
  assert(Array.isArray(result.data.credentials))
  checked('provider cards receive safe configured status')
  const body = {
    provider: 'deepgram',
    capability: 'stt',
    model: 'gpt-4o-mini',
    enabled: false,
    isDefault: false,
  }
  result = await call('/app-api/platform/integrations', body)
  assert.equal(result.response.status, 422)
  assert.equal(result.data.error.code, 'INVALID_MODEL')
  checked('API rejects incompatible Deepgram model before writing')
  result = await call('/app-api/platform/integrations', {
    ...body,
    model: 'nova-3',
    credentials: { UNKNOWN_FIELD: 'synthetic-rejected-value' },
  })
  assert.equal(result.response.status, 422)
  assert.equal(result.data.error.code, 'INVALID_CREDENTIAL_FIELD')
  checked('API rejects credential fields outside the allowlist')
  result = await call('/app-api/platform/provider-credentials?provider=invalid')
  assert.equal(result.response.status, 422)
  checked('API rejects unsupported providers')
  console.log(
    `${checks} production HTTP checks passed. No provider settings or real credentials changed.`,
  )
} finally {
  // End only this verification session; preserve the user's other signed-in sessions.
  if (cookie) await getAuth('platform').api.signOut({ headers: new Headers({ cookie }) })
  await getPool().end()
}
