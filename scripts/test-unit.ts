import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

// These suites require the disposable database and/or its isolated HTTP server.
const isolated = new Set([
  'mysql.test.ts',
  'voice.test.ts',
  'integrations.test.ts',
  'providers.test.ts',
  'voice-http.test.ts',
  'agora-no-sarvam.test.ts',
  'platform-http.test.ts',
  'workflow-repairs.test.ts',
])
const files = readdirSync(new URL('../tests/', import.meta.url))
  .filter((file) => /\.test\.tsx?$/.test(file) && !isolated.has(file))
  .sort()
const client = files.filter((file) => file.endsWith('.tsx') || file === 'shop-api.test.ts')
const server = files.filter((file) => !client.includes(file))
for (const [flags, suites] of [
  [['--conditions=react-server'], server],
  [[], client],
] as const) {
  console.log(`Running ${suites.length} ${flags.length ? 'server/pure' : 'UI/client'} test files.`)
  const result = spawnSync(
    process.execPath,
    [
      ...flags,
      '--experimental-test-module-mocks',
      '--import',
      'tsx',
      '--test',
      ...suites.map((file) => `tests/${file}`),
    ],
    { stdio: 'inherit' },
  )
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
