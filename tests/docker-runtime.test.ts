import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

test('Docker bootstrap preserves credentials and refuses incomplete volumes', async () => {
  const files = new Map<string, string>()
  const permissions = new Map<string, number>()
  let writes = 0
  const filesystem = mock.module('node:fs/promises', {
    namedExports: {
      mkdir: async () => {},
      readFile: async (path: string) => {
        if (!files.has(path)) throw Object.assign(new Error('Missing file'), { code: 'ENOENT' })
        return files.get(path)
      },
      writeFile: async (path: string, value: string) => {
        writes++
        files.set(path, value)
      },
      chmod: async (path: string, mode: number) => {
        permissions.set(path, mode)
      },
      chown: async () => {},
    },
  })
  let attempt = 0
  const bootstrap = () =>
    import(new URL(`../docker/init-runtime.mjs?test=${++attempt}`, import.meta.url).href)
  try {
    await bootstrap()
    const env = files.get('/app/runtime/.env.local')!
    const password = files.get('/run/dukaan-db/mysql-password')!.trim()
    assert.ok(env.includes(`MYSQL_PASSWORD=${password}\n`))
    assert.ok(/BETTER_AUTH_SECRET=.+\n/.test(env))
    assert.ok(/PROVIDER_CREDENTIALS_ENCRYPTION_KEY=.+\n/.test(env))
    assert.equal(permissions.get('/app/runtime/.env.local'), 0o600)
    assert.equal(permissions.get('/app/runtime'), 0o700)
    assert.equal(permissions.get('/run/dukaan-db'), 0o700)
    await bootstrap()
    assert.equal(writes, 3, 'Restart must not write or rotate existing secrets')
    files.delete('/app/runtime/.env.local')
    await assert.rejects(bootstrap, /runtime volume is missing/)
    assert.equal(writes, 3, 'Missing app volume must not silently rotate keys')
    files.set('/app/runtime/.env.local', env)
    files.set('/run/dukaan-db/mysql-password', 'mismatched-test-password')
    await assert.rejects(bootstrap, /incomplete or mismatched/)
    assert.equal(writes, 3, 'Mismatch must not overwrite credentials')
  } finally {
    filesystem.restore()
  }
})
