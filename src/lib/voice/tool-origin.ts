import 'server-only'
import { ApiError } from '../api-error'

export type ToolOriginMode = { mode: 'local' } | { mode: 'remote'; origin: string }

function isLoopback(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1'
}

export function resolveToolOrigin(env: NodeJS.ProcessEnv = process.env): ToolOriginMode {
  const configured = env.APP_PUBLIC_URL?.trim() || env.NEXT_PUBLIC_SITE_URL?.trim()
  if (!configured && env.NODE_ENV !== 'production') return { mode: 'local' }

  let url: URL
  try {
    if (!configured) throw new Error('Missing public application URL')
    url = new URL(configured)
  } catch {
    throw new ApiError(
      503,
      'PUBLIC_CALLBACK_REQUIRED',
      'Remote Agora shop tools require a publicly reachable HTTPS application URL. Set APP_PUBLIC_URL, or use local browser mode in development.',
    )
  }

  if (env.NODE_ENV !== 'production' && url.protocol === 'http:' && isLoopback(url.hostname))
    return { mode: 'local' }

  if (
    url.protocol !== 'https:' ||
    isLoopback(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new ApiError(
      503,
      'PUBLIC_CALLBACK_REQUIRED',
      'Remote Agora shop tools require a publicly reachable HTTPS application URL. Set APP_PUBLIC_URL, or use local browser mode in development.',
    )
  return { mode: 'remote', origin: url.origin }
}

export async function verifyPublicToolOrigin(origin: string) {
  try {
    const response = await fetch(`${origin}/app-api/voice/tools/health`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    })
    if (response.ok) return
  } catch {
    // The message below intentionally avoids exposing upstream response bodies.
  }
  throw new ApiError(
    503,
    'PUBLIC_CALLBACK_UNREACHABLE',
    'The configured HTTPS application URL did not respond to the public Agora tool health check. Verify APP_PUBLIC_URL and deployment reachability.',
  )
}
