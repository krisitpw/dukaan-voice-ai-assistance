import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const { getPool } = await import('../src/lib/mysql/database')
const { getAuth } = await import('../src/lib/mysql/auth')
const { getMigrations } = await import('better-auth/db/migration')
const db = getPool()
try {
  const connection = await db.getConnection()
  try {
    const [lock] = await connection.query<any[]>(
      "SELECT GET_LOCK('dukaan_schema_migrations', 10) AS acquired",
    )
    if (!lock[0]?.acquired) throw new Error('Another migration is running.')
    await connection.query(
      'CREATE TABLE IF NOT EXISTS dukaan_migrations (version varchar(100) PRIMARY KEY, checksum varchar(64) NOT NULL, appliedAt datetime(3) NOT NULL) ENGINE=InnoDB',
    )
    for (const realm of ['shop', 'platform'] as const) {
      const migrations = await getMigrations(getAuth(realm).options)
      await migrations.runMigrations()
      console.log(`Verified Better Auth ${realm} schema.`)
    }
    for (const file of (await readdir(new URL('../migrations/', import.meta.url)))
      .filter((file) => /^\d+_[a-z_]+\.sql$/.test(file))
      .sort()) {
      const version = file.replace(/\.sql$/, '')
      const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const [versions] = await connection.query<any[]>(
        'SELECT checksum FROM dukaan_migrations WHERE version=?',
        [version],
      )
      if (versions.length && versions[0].checksum !== checksum)
        throw new Error('Applied migration was modified. Add a new version instead.')
      if (!versions.length) {
        for (const statement of sql
          .replace(/^--.*$/gm, '')
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean))
          await connection.query(statement)
        await connection.execute('INSERT INTO dukaan_migrations VALUES (?, ?, UTC_TIMESTAMP(3))', [
          version,
          checksum,
        ])
        console.log(`Applied ${version} (additive migration).`)
      } else console.log(`${version} already applied.`)
    }
    await connection.query("SELECT RELEASE_LOCK('dukaan_schema_migrations')")
  } finally {
    connection.release()
  }
} finally {
  await db.end()
}
