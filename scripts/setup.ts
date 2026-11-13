import { config } from 'dotenv'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, chmod } from 'node:fs/promises'
config({ path: '.env.local', quiet: true })
for (const [name, size] of [
  ['BETTER_AUTH_SECRET', 48],
  ['PROVIDER_CREDENTIALS_ENCRYPTION_KEY', 32],
] as const) {
  if (process.env[name]) continue
  const path = '.env.local',
    existing = await readFile(path, 'utf8').catch(() => '')
  const secret = randomBytes(size).toString('base64')
  await writeFile(
    path,
    existing
      .split('\n')
      .filter((line) => !line.startsWith(`${name}=`))
      .join('\n') + `\n${name}=${secret}\n`,
  )
  await chmod(path, 0o600)
  process.env[name] = secret
}
await import('./migrate')
// Migrate closes its pool. Seed in a fresh process via its dedicated command.
