import 'server-only'
import { timed } from '../performance'
import { createPool, type PoolConnection } from 'mysql2/promise'

const globalDB = globalThis as unknown as { dukaanDB?: ReturnType<typeof createPool> }
export function getPool() {
  if (!globalDB.dukaanDB) {
    globalDB.dukaanDB = createPool({
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_PORT || 3307),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD ?? '',
      database: process.env.MYSQL_DATABASE || 'dukaan_voice_ai_db',
      // Explicit TCP port takes precedence; sockets are opt-in.
      ...(process.env.MYSQL_USE_SOCKET === 'true' ? { socketPath: process.env.MYSQL_SOCKET } : {}),
      timezone: 'Z',
      connectionLimit: 10,
      waitForConnections: true,
      queueLimit: 100,
      connectTimeout: 10000,
      decimalNumbers: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      multipleStatements: false,
    })
  }
  return globalDB.dukaanDB
}
export async function transaction<T>(run: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await timed('pool', () => getPool().getConnection())
  try {
    await connection.beginTransaction()
    const result = await run(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
