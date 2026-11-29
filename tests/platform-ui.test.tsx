import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import PlatformLogin from '../src/components/platform/Login'
import PlatformShell from '../src/components/platform/Shell'
import {
  OverviewView,
  ShopTable,
  SubscriptionTable,
  AnalyticsView,
  AuditView,
  PlansView,
  PlatformSettingsView,
} from '../src/components/platform/Views'
import { ProvisionShop, AccessResult, PlanFields } from '../src/components/platform/forms'
import { Trend, Distribution, Loading, ErrorState, Empty } from '../src/components/platform/ui'
import {
  platformNavigation,
  type PlatformOverview,
  type PlatformAnalytics,
} from '../src/lib/platform-console'
const overview: PlatformOverview = {
  shops: 0,
  activeShops: 0,
  subscriptions: 0,
  voiceCalls: 0,
  activeSubscriptions: 0,
  expiring: 0,
  expired: 0,
  trial: 0,
  aiUsage: 0,
  revenue: 0,
  growth: [],
  distribution: [],
  voiceTrend: [],
  latest: [],
  activity: [],
}
test('reference platform login stands alone and exposes secure accessible sign-in controls', () => {
  const html = renderToStaticMarkup(<PlatformLogin onSuccess={async () => {}} />)
  for (const text of [
    'Every shop.',
    'One powerful',
    'platform.',
    'Welcome to Dukaan AI',
    'Platform login',
    'Administrator email',
    'Password',
    'Show password',
    'Sign in to platform',
    'Invite-only administration',
    'AI-powered commerce',
    'Multi-shop management',
  ])
    assert(html.includes(text), text)
  assert.match(html, /type="password"/)
  assert.match(html, /autoComplete="current-password"/i)
  assert.doesNotMatch(html, /Create admin|Sign up|Platform navigation|Notification/)
})
test('authenticated shell includes all real modules and URL navigation without fake notifications', () => {
  const html = renderToStaticMarkup(
    <PlatformShell
      user={{
        id: 'a',
        name: 'Actual Admin',
        email: 'admin@example.invalid',
        canReadBusinessRecords: false,
      }}
      location={{ view: 'shops' }}
      navigate={() => {}}
      logout={() => {}}
      loggingOut={false}
    >
      <p>Actual page</p>
    </PlatformShell>,
  )
  for (const item of platformNavigation) {
    assert(html.includes(item.label.replaceAll('&', '&amp;')))
    assert(html.includes(`view=${item.id}`))
  }
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1)
  assert.match(html, /Open navigation/)
  assert.match(html, /Close navigation/)
  assert.match(html, /Actual Admin/)
  assert.match(html, /Sign out/)
  assert.doesNotMatch(html, /unread|Notifications|99\+/)
})
test('all management modules render useful empty states instead of sample business data', () => {
  const analytics: PlatformAnalytics = {
    requests: 0,
    failures: 0,
    latencyMs: null,
    aiRequests: 0,
    voiceSeconds: 0,
    whatsapp: 0,
    breakdown: [],
    shops: [],
  }
  const components = [
    <OverviewView overview={overview} navigate={() => {}} />,
    <ShopTable shops={[]} open={() => {}} />,
    <SubscriptionTable rows={[]} manage={() => {}} />,
    <AnalyticsView analytics={analytics} rows={[]} />,
    <AuditView rows={[]} />,
    <PlansView rows={[]} edit={() => {}} subscribers={() => {}} />,
  ]
  for (const component of components) {
    const html = renderToStaticMarkup(component)
    assert.match(html, /No /)
    assert.doesNotMatch(html, /1,248|52,480|Rajesh|Gupta/)
  }
})
test('charts expose actual values, accessible data and empty states', () => {
  const chart = renderToStaticMarkup(
    <Trend title="Shop growth" points={[{ date: '2026-11-29', count: 7 }]} />,
  )
  assert.match(chart, /2026-11-29: 7/)
  assert.match(chart, /View chart data/)
  assert.match(renderToStaticMarkup(<Distribution items={[]} />), /No active subscriptions/)
  assert.match(
    renderToStaticMarkup(<Distribution items={[{ label: 'Real plan', count: 3 }]} />),
    /Real plan/,
  )
})
test('provisioning begins with real owner fields and setup links are explicit one-use secrets', () => {
  const wizard = renderToStaticMarkup(
    <ProvisionShop close={() => {}} onSaved={() => {}} onAccess={() => {}} />,
  )
  for (const label of [
    'Owner',
    'Shop',
    'Subscription',
    'Account access',
    'Review',
    'Owner full name',
    'Mobile number',
  ])
    assert(wizard.includes(label))
  assert.doesNotMatch(wizard, /Permanent password|defaultPassword/)
  const setup = renderToStaticMarkup(
    <AccessResult
      access={{
        delivery: 'manual',
        setupURL: 'http://localhost/?resetToken=synthetic-test',
        expiresAt: new Date().toISOString(),
        message: 'Share privately',
      }}
      close={() => {}}
    />,
  )
  assert.match(setup, /one hour/)
  assert.match(setup, /once/)
  assert.match(setup, /not saved in browser storage/)
})
test('existing plan fields, supported settings and loading/error affordances remain available', () => {
  const fields = renderToStaticMarkup(<PlanFields />)
  for (const field of [
    'voiceMinutes',
    'aiRequests',
    'maxUsers',
    'maxShops',
    'maxProducts',
    'maxBills',
    'whatsappEnabled',
    'reportsEnabled',
    'active',
  ])
    assert(fields.includes(`name="${field}"`))
  const settings = renderToStaticMarkup(
    <PlatformSettingsView version={0} onSaved={() => {}} navigate={() => {}} />,
  )
  assert.match(settings, /registrationEnabled/)
  assert.match(settings, /Support email/)
  assert.doesNotMatch(settings, /Upload logo|Save notification/)
  assert.match(renderToStaticMarkup(<Loading />), /role="status"/)
  assert.match(renderToStaticMarkup(<ErrorState error="Actual error" retry={() => {}} />), /Retry/)
  assert.match(renderToStaticMarkup(<Empty />), /No matching records/)
})
