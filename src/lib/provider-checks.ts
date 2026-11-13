import 'server-only'
import { ApiError } from './api-error'
export async function verifyDeepgramKey(key: string) {
  const response = await fetch('https://api.deepgram.com/v1/auth/token', {
    headers: { Authorization: `Token ${key}` },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok)
    throw new ApiError(
      422,
      'CONNECTION_FAILED',
      `Deepgram rejected the credential check (${response.status}). Check the key and its permissions.`,
    )
  // Provider auth details and possible tokens must never enter our response or logs.
  await response.arrayBuffer()
  return {
    verification: 'credentials' as const,
    message: 'API key verified. Attach an audio sample to test speech recognition.',
  }
}
