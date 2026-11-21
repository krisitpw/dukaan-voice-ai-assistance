import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
const timings = new AsyncLocalStorage<{
  queries: number
  dbMs: number
  poolWaitMs: number
  providerMs: number
}>()
export function recordTiming(kind: 'db' | 'pool' | 'provider', ms: number) {
  const data = timings.getStore()
  if (!data) return
  if (kind === 'db') {
    data.queries++
    data.dbMs += ms
  } else if (kind === 'pool') data.poolWaitMs += ms
  else data.providerMs += ms
}
export async function timed<T>(
  kind: 'db' | 'pool' | 'provider',
  run: () => Promise<T>,
): Promise<T> {
  const start = performance.now()
  try {
    return await run()
  } finally {
    recordTiming(kind, performance.now() - start)
  }
}
/** Never includes user IDs, URLs, transcripts, SQL, keys or error messages. */
export function instrumentRoute(name: string, handler: (request: Request) => Promise<Response>) {
  return (request: Request) =>
    timings.run({ queries: 0, dbMs: 0, poolWaitMs: 0, providerMs: 0 }, async () => {
      const start = performance.now()
      let status = 500
      try {
        const response = await handler(request)
        status = response.status
        const data = timings.getStore()!
        response.headers.set(
          'Server-Timing',
          `app;dur=${(performance.now() - start).toFixed(1)}, db;dur=${data.dbMs.toFixed(1)}, pool;dur=${data.poolWaitMs.toFixed(1)}, provider;dur=${data.providerMs.toFixed(1)}`,
        )
        return response
      } finally {
        if (process.env.DUKAAN_PERFORMANCE_LOGS === 'true')
          console.info(
            '[performance]',
            JSON.stringify({
              operation: name,
              status,
              error: status >= 400,
              elapsedMs: Math.round(performance.now() - start),
              ...timings.getStore(),
            }),
          )
      }
    })
}
