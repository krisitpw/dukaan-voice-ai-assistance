import { ApiError } from './api-error'

export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>()
  private cleanupAt = 0

  constructor(private readonly maxBuckets = 10_000) {}

  enforce(key: string, limit = 40, windowMs = 60_000, now = Date.now()) {
    if (now >= this.cleanupAt || this.buckets.size >= this.maxBuckets) {
      for (const [key, bucket] of this.buckets) if (bucket.resetAt <= now) this.buckets.delete(key)
      this.cleanupAt = now + 60_000
    }
    const current = this.buckets.get(key)
    if (!current || current.resetAt <= now) {
      // Never evict an active bucket and reset its limit to admit a new key.
      if (!current && this.buckets.size >= this.maxBuckets) this.reject()
      this.buckets.set(key, { count: 1, resetAt: now + windowMs })
      return
    }
    if (current.count >= limit) this.reject()
    current.count += 1
  }

  private reject(): never {
    throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.')
  }
}

const limiter = new RateLimiter()
export function enforceRateLimit(key: string, limit = 40, windowMs = 60_000) {
  limiter.enforce(key, limit, windowMs)
}
