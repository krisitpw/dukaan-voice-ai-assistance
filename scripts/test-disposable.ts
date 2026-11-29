import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { createPool } from 'mysql2/promise'
const database = 'dukaan_test_' + randomBytes(6).toString('hex')
const admin = createPool({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3307),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  multipleStatements: false,
})
const env: NodeJS.ProcessEnv = {
  ...process.env,
  MYSQL_DATABASE: database,
  DUKAAN_TEST_ISOLATION: '1',
  SARVAM_API_KEY: '',
  RESEND_API_KEY: '',
  AUTH_EMAIL_FROM: '',
  PROVIDER_CREDENTIALS_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
}
let server: ReturnType<typeof spawn> | undefined
function run(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn('pnpm', args, { env, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${args.join(' ')} exited ${code}`)),
    )
  })
}
try {
  if (!/^dukaan_test_[a-f0-9]{12}$/.test(database)) throw new Error('Unsafe test database name')
  await admin.query(
    `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  )
  console.log('Created isolated disposable database; application records remain untouched.')
  await run(['db:migrate'])
  if (!process.argv.includes('--http-only'))
    for (const suite of ['test:mysql', 'test:voice', 'test:integrations', 'test:providers'])
      await run([suite])
  const portServer = createServer()
  await new Promise<void>((resolve) => portServer.listen(0, '127.0.0.1', resolve))
  const port = (portServer.address() as { port: number }).port
  await new Promise<void>((resolve) => portServer.close(() => resolve()))
  const origin = `http://localhost:${port}`
  Object.assign(env, {
    PORT: String(port),
    NEXT_PUBLIC_SITE_URL: origin,
    FIGMA_PUBLIC_URL: '',
    DUKAAN_TEST_BASE_URL: origin,
  })
  server = spawn('pnpm', ['dev'], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let startup = ''
  server.stdout?.on('data', (chunk) => {
    startup += String(chunk)
  })
  server.stderr?.on('data', (chunk) => {
    startup += String(chunk)
  })
  let ready = false
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const r = await fetch(origin + '/app-api/auth/me', { signal: AbortSignal.timeout(2000) })
      if (r.status === 401) {
        ready = true
        break
      }
    } catch {}
    if (server.exitCode !== null) break
    await delay(500)
  }
  if (!ready) throw new Error('Isolated HTTP server failed to start: ' + startup.slice(-1800))
  console.log('Started authenticated HTTP checks against the disposable database.')
  await run([
    'exec',
    'node',
    '--conditions=react-server',
    '--import',
    'tsx',
    '--test',
    'tests/platform-http.test.ts',
  ])
  await run([
    'exec',
    'node',
    '--conditions=react-server',
    '--import',
    'tsx',
    '--test',
    'tests/voice-http.test.ts',
  ])
  await run([
    'exec',
    'node',
    '--conditions=react-server',
    '--import',
    'tsx',
    '--test',
    'tests/agora-no-sarvam.test.ts',
  ])
  await run([
    'exec',
    'node',
    '--conditions=react-server',
    '--import',
    'tsx',
    '--test',
    'tests/workflow-repairs.test.ts',
  ])
} finally {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {}
    await delay(800)
  }
  // Only the exact random database created by this process can be dropped.
  await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
  await admin.end()
  console.log('Removed isolated test database.')
}
