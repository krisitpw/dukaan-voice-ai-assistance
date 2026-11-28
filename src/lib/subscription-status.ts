import type { Subscription } from '@/payload-types'
export type SubscriptionOverview = {
  state: 'active' | 'expired' | 'inactive' | 'upcoming' | 'missing'
  planName?: string
  startsAt?: string
  endsAt?: string
}
export function subscriptionState(
  subscription: Pick<Subscription, 'status' | 'startsAt' | 'endsAt'> | null,
  planActive: boolean,
  now = Date.now(),
): SubscriptionOverview['state'] {
  if (!subscription) return 'missing'
  if (Date.parse(subscription.endsAt) <= now) return 'expired'
  if (!planActive || !['active', 'trial'].includes(subscription.status)) return 'inactive'
  if (Date.parse(subscription.startsAt) > now) return 'upcoming'
  return 'active'
}
