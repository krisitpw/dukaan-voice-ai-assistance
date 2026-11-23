import 'server-only'
import { ApiError } from '../api-error'

export type ToolOriginMode = { mode: 'local' } | { mode: 'remote'; origin: string }

function isLoopback(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1'
  )
}
function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isLoopback(host) || host.endsWith('.local') || !host.includes('.')) return true
  const parts = host.split('.').map(Number)
  if (parts.length === 4 && parts.every(Number.isInteger)) {
    const [a, b] = parts
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  return host.includes(':') // Literal IPv6 origins need a public DNS name for the callback.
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
    isPrivateHost(url.hostname) ||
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
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const body = await response.json()
      if (body?.ok === true && body?.service === 'dukaan-voice-tools') return
    }
  } catch {
    // The message below intentionally avoids exposing upstream response bodies.
  }
  throw new ApiError(
    503,
    'PUBLIC_CALLBACK_UNREACHABLE',
    'The configured HTTPS application URL did not respond to the public Agora tool health check. Verify APP_PUBLIC_URL and deployment reachability.',
  )
}
