import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile, chmod, chown } from 'node:fs/promises'

const runtime = '/app/runtime'
const credentials = '/run/dukaan-db'
await mkdir(runtime, { recursive: true })
await mkdir(credentials, { recursive: true })

async function readOptional(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}
async function save(path, contents) {
  await writeFile(path, contents, { mode: 0o600 })
  await chmod(path, 0o600)
  await chown(path, 1000, 1000)
}

const envPath = `${runtime}/.env.local`
const passwordPath = `${credentials}/mysql-password`
const rootPath = `${credentials}/root-password`
const [existing, dbPassword, rootPassword] = await Promise.all([
  readOptional(envPath),
  readOptional(passwordPath),
  readOptional(rootPath),
])

if (existing !== null) {
  // Never rotate keys/passwords on restart or silently repair mismatched volumes.
  const values = Object.fromEntries(
    existing
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf('=')
        return [line.slice(0, separator), line.slice(separator + 1)]
      }),
  )
  if (
    !dbPassword ||
    !rootPassword ||
    values.MYSQL_PASSWORD !== dbPassword.trim() ||
    !values.BETTER_AUTH_SECRET ||
    !values.PROVIDER_CREDENTIALS_ENCRYPTION_KEY
  )
    throw new Error(
      'Docker runtime volumes are incomplete or mismatched. Restore their matching backup; do not reset the database.',
    )
} else {
  if (dbPassword !== null || rootPassword !== null)
    throw new Error(
      'Docker app runtime volume is missing or initialization was interrupted. Restore matching volumes before starting; existing secrets were not replaced.',
    )
  const password = randomBytes(32).toString('hex')
  await save(passwordPath, password + '\n')
  await save(rootPath, randomBytes(48).toString('hex') + '\n')
  await save(
    envPath,
    `MYSQL_PASSWORD=${password}\nBETTER_AUTH_SECRET=${randomBytes(48).toString('base64')}\nPROVIDER_CREDENTIALS_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}\n`,
  )
}
await chown(runtime, 1000, 1000)
await chmod(runtime, 0o700)
await chmod(credentials, 0o700)
console.log('Docker runtime credentials ready; existing values preserved.')
