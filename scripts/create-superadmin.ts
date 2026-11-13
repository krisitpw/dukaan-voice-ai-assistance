import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { readFileSync } from 'node:fs'
const { getPool } = await import('../src/lib/mysql/database')
const { getAuth } = await import('../src/lib/mysql/auth')
const { getStore } = await import('../src/lib/mysql/store')
const input = JSON.parse(readFileSync(0, 'utf8')) as {
  email: string
  password: string
  name?: string
}
const db = getPool()
try {
  const store = await getStore(),
    email = input.email.toLowerCase()
  if (
    (
      await store.count({
        collection: 'superadmins',
        where: { email: { equals: email } },
        overrideAccess: true,
      })
    ).totalDocs
  )
    throw new Error('Superadmin already exists; refusing to reset credentials.')
  const created = await getAuth('platform').api.signUpEmail({
    body: { email, password: input.password, name: input.name || 'Platform Administrator' },
  })
  try {
    await store.createProfile('superadmins', created.user.id, {
      email,
      name: input.name || 'Platform Administrator',
      active: true,
      canReadBusinessRecords: false,
    })
  } catch (error) {
    await db.execute('DELETE FROM dukaan_platform_auth_user WHERE id=?', [created.user.id])
    throw error
  }
  // Bootstrap does not leave an authenticated session behind.
  await db.execute('DELETE FROM dukaan_platform_auth_session WHERE userId=?', [created.user.id])
  console.log('Superadmin created successfully. Password was hashed by Better Auth.')
} finally {
  await db.end()
}
