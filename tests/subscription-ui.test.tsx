import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import SubscriptionStatusPanel from '../src/components/SubscriptionStatusPanel'
import type { Plan, Subscription } from '../src/payload-types'
test('expired account shows actual expiry and previous usage without fabricated zero limits', () => {
  const html = renderToStaticMarkup(
    <SubscriptionStatusPanel
      plan={null}
      subscription={null}
      overview={{
        state: 'expired',
        planName: 'Free Trial',
        startsAt: '2026-11-13T20:49:14.761Z',
        endsAt: '2026-11-27T20:49:14.761Z',
      }}
      usage={{ aiRequests: 206, voiceMinutes: 244.2 }}
      plans={[]}
    />,
  )
  for (const value of [
    'Free Trial expired',
    '28 Nov 2026',
    'IST',
    '206',
    '245',
    'used',
    'no active allowance',
  ])
    assert(html.includes(value), value)
  assert.doesNotMatch(html, /<progress|206 \/ 0|245 \/ 0|Activation required/)
  const active = renderToStaticMarkup(
    <SubscriptionStatusPanel
      plan={{ name: 'Free Trial', aiRequests: 1000, voiceMinutes: 10000 } as Plan}
      subscription={{ endsAt: '2026-12-13T20:49:14.761Z' } as Subscription}
      usage={{ aiRequests: 206, voiceMinutes: 244.2 }}
      plans={[]}
    />,
  )
  assert.match(active, /206 \/ 1000/)
  assert.match(active, /245 \/ 10000/)
  assert.equal((active.match(/<progress/g) || []).length, 2)
})
