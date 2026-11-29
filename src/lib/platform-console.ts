import type { Shop, Subscription, UsageEvent, PlatformAuditLog } from '@/payload-types'
import type { IconName } from '@/components/shop/ShopIcon'

export const platformNavigation = [
  { id: 'overview', label: 'Overview', icon: 'home', group: 'Management' },
  { id: 'shops', label: 'Shopkeepers', icon: 'store', group: 'Management' },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'wallet', group: 'Management' },
  { id: 'plans', label: 'Plans & Pricing', icon: 'box', group: 'Management' },
  { id: 'integrations', label: 'AI Providers', icon: 'spark', group: 'Platform & integrations' },
  { id: 'voice-engines', label: 'AI Voice Engines', icon: 'mic', group: 'Platform & integrations' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp', group: 'Platform & integrations' },
  { id: 'firebase', label: 'Authentication', icon: 'shield', group: 'Platform & integrations' },
  { id: 'usage', label: 'Usage Analytics', icon: 'chart', group: 'Monitoring & security' },
  { id: 'audit', label: 'Audit Logs', icon: 'book', group: 'Monitoring & security' },
  { id: 'settings', label: 'Platform Settings', icon: 'settings', group: 'System' },
] as const satisfies readonly { id: string; label: string; icon: IconName; group: string }[]
export type PlatformView = (typeof platformNavigation)[number]['id']
export type PlatformLocation = { view: PlatformView; shop?: string; tab?: string; plan?: string }
export function readPlatformLocation(search: string): PlatformLocation {
  const params = new URLSearchParams(search)
  const view = platformNavigation.find((item) => item.id === params.get('view'))?.id || 'overview'
  return {
    view,
    shop: view === 'shops' ? params.get('shop') || undefined : undefined,
    tab: params.get('tab') || undefined,
    plan: params.get('plan') || undefined,
  }
}
export function platformHref(location: PlatformLocation) {
  const params = new URLSearchParams({ view: location.view })
  if (location.shop) params.set('shop', location.shop)
  if (location.tab) params.set('tab', location.tab)
  if (location.plan) params.set('plan', location.plan)
  return `/superadmin?${params}`
}
export type PlatformIdentity = {
  id: string
  name: string
  email: string
  canReadBusinessRecords: boolean
}
export type PlatformShop = Shop & {
  ownerName: string
  ownerEmail: string
  ownerPhone: string
  ownerActive: boolean
  planId: string | null
  planName: string | null
  subscriptionStatus: string | null
}
export type PlatformSubscription = Subscription & {
  shopName: string
  planName: string
  effectiveStatus: string
}
export type PlatformUsage = UsageEvent & { shopName: string }
export type PlatformAudit = PlatformAuditLog & {
  actorName: string
  actorEmail: string
  shopName: string
}
export type Aggregate = {
  label: string
  count: number
  units?: number
  failures?: number
  latencyMs?: number | null
  capability?: string
}
export type PlatformOverview = {
  shops: number
  activeShops: number
  subscriptions: number
  voiceCalls: number
  activeSubscriptions: number
  expiring: number
  expired: number
  trial: number
  aiUsage: number
  revenue: number
  growth: { date: string; count: number }[]
  distribution: Aggregate[]
  voiceTrend: { date: string; count: number }[]
  latest: PlatformShop[]
  activity: PlatformAudit[]
}
export type PlatformAnalytics = {
  requests: number
  failures: number
  latencyMs: number | null
  aiRequests: number
  voiceSeconds: number
  whatsapp: number
  breakdown: Aggregate[]
  shops: Aggregate[]
}
