import { ApiError } from './app-auth'

const buckets = new Map<string, { count: number; resetAt: number }>()

export function enforceRateLimit(key: string, limit = 40, windowMs = 60_000) {
  const now = Date.now()
  const current = buckets.get(key)
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return
  }
  current.count += 1
  if (current.count > limit) {
    throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.')
  }
}
