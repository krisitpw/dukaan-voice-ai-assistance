import test from 'node:test'
import assert from 'node:assert/strict'
import { RateLimiter } from '../src/lib/rate-limit'
import { ApiError } from '../src/lib/api-error'

function limited(run: () => void) {
  assert.throws(
    run,
    (error: unknown) =>
      error instanceof ApiError && error.status === 429 && error.code === 'RATE_LIMITED',
  )
}

test('rate limits keep separate keys, reject excess requests and reset at expiry', () => {
  const limiter = new RateLimiter()
  limiter.enforce('shop-a', 2, 100, 0)
  limiter.enforce('shop-a', 2, 100, 1)
  limited(() => limiter.enforce('shop-a', 2, 100, 2))
  limiter.enforce('shop-b', 2, 100, 2)
  limiter.enforce('shop-a', 2, 100, 100)
  limiter.enforce('shop-a', 2, 100, 101)
  limited(() => limiter.enforce('shop-a', 2, 100, 102))
})

test('capacity never evicts live limits and expired buckets free capacity', () => {
  const limiter = new RateLimiter(2)
  limiter.enforce('a', 1, 100, 0)
  limiter.enforce('b', 2, 1000, 0)
  limited(() => limiter.enforce('c', 1, 100, 1))
  limited(() => limiter.enforce('a', 1, 100, 1))
  limiter.enforce('b', 2, 1000, 2)
  limiter.enforce('c', 1, 100, 100)
  limited(() => limiter.enforce('b', 2, 1000, 100))
})
